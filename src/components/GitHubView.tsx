import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  FolderGit2,
  GitBranch,
  KeyRound,
  LogOut,
  Play,
  RefreshCw,
  UploadCloud,
  Workflow,
  XCircle,
} from 'lucide-react';

interface GitHubStatusResponse {
  connected: boolean;
  source: 'env' | 'oauth' | 'request' | null;
  oauthConfigured: boolean;
  envTokenConfigured: boolean;
  callbackUrl: string;
  user: {
    login: string;
    avatarUrl: string;
    profileUrl: string;
  } | null;
  error?: string;
}

interface PushResult {
  commitSha: string;
  commitUrl: string;
  repoUrl: string;
  branch: string;
  filesCount: number;
  workflowFiles?: string[];
}

const DEFAULT_REPO_OWNER = 'iimranchughtaii-alt';
const DEFAULT_REPO_NAME = 'Defect-Note-Database';
const LAST_REPO_URL_KEY = 'royal_fan_qc_db_last_gh_repo';

const CLASSIC_TOKEN_URL =
  'https://github.com/settings/tokens/new?scopes=repo,workflow,read:user&description=Defect-Note-Database%20(iimranchughtaii-alt)';

const WORKFLOW_YAML_PREVIEW = `name: Build Defect Note Database (Android 14 APK)

on:
  push:
    branches: [main, master]
  workflow_dispatch:

permissions:
  contents: write

jobs:
  build-android-14-apk:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - uses: oven-sh/setup-bun@v2
      - run: bun install --frozen-lockfile || npm install --legacy-peer-deps --no-audit --no-fund
      - run: npm run lint
      - run: npm run build
      - uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '17'
      - name: Preserve Android signing keystore for in-place APK updates
        uses: actions/cache@v4
        with:
          path: ~/.android
          key: royal-fan-defectnote-db-keystore-v1
      - name: Configure Android 14 SDK (API 34)
        run: |
          SDK_ROOT="\${ANDROID_HOME:-\${ANDROID_SDK_ROOT:-/usr/local/lib/android/sdk}}"
          echo "ANDROID_HOME=\$SDK_ROOT" >> "\$GITHUB_ENV"
          echo "ANDROID_SDK_ROOT=\$SDK_ROOT" >> "\$GITHUB_ENV"
      - run: bun add @capacitor/core@^6.2.0 @capacitor/cli@^6.2.0 @capacitor/android@^6.2.0 @capacitor/filesystem@^6.0.0 @capacitor/share@^6.0.0 && npx cap add android
      - name: Configure Android 14 SDK, Red Royal icon & version bump
        run: |
          sed -i "s/versionCode [0-9]*/versionCode \$((100 + GITHUB_RUN_NUMBER))/" android/app/build.gradle
          sed -i "s/versionName \"[^\"]*\"/versionName \"2.0.\${GITHUB_RUN_NUMBER}\"/" android/app/build.gradle
          command -v convert >/dev/null 2>&1 || (sudo apt-get update -qq && sudo apt-get install -y -qq imagemagick)
          rm -f android/app/src/main/res/drawable*/ic_launcher_foreground*
          npx cap sync android
      - name: Build Android 14 APK
        run: cd android && chmod +x gradlew && ./gradlew assembleDebug --no-daemon && cp app/build/outputs/apk/debug/app-debug.apk ../Defect-Note-Database-Android14.apk
      - uses: actions/upload-artifact@v4
        with:
          name: defect-note-database-android14-apk
          path: Defect-Note-Database-Android14.apk
      - uses: softprops/action-gh-release@v2
        continue-on-error: true
        with:
          tag_name: android14-latest
          files: Defect-Note-Database-Android14.apk`;

function loadSavedRepoUrl(): string {
  try {
    return (
      localStorage.getItem(LAST_REPO_URL_KEY) ||
      `https://github.com/${DEFAULT_REPO_OWNER}/${DEFAULT_REPO_NAME}`
    );
  } catch {
    return `https://github.com/${DEFAULT_REPO_OWNER}/${DEFAULT_REPO_NAME}`;
  }
}

export const GitHubView: React.FC = () => {
  const [subTab, setSubTab] = useState<'push' | 'workflow'>('push');
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [status, setStatus] = useState<GitHubStatusResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [username, setUsername] = useState(DEFAULT_REPO_OWNER);
  const [repoName, setRepoName] = useState(DEFAULT_REPO_NAME);
  const [branch, setBranch] = useState('main');
  // Kept strictly in memory only — never persisted to localStorage or sessionStorage
  const [tokenInput, setTokenInput] = useState('');
  const [showToken, setShowToken] = useState(false);

  const [savedRepoUrl, setSavedRepoUrl] = useState<string>(loadSavedRepoUrl);
  const [pushing, setPushing] = useState(false);
  const [pushResult, setPushResult] = useState<PushResult | null>(null);
  const [copiedWorkflow, setCopiedWorkflow] = useState(false);
  const [copyingSource, setCopyingSource] = useState(false);
  const [copiedSource, setCopiedSource] = useState(false);

  const fetchStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch('/api/github/status', {
        credentials: 'include',
      });
      const data = (await res.json()) as GitHubStatusResponse;
      setStatus(data);
    } catch {
      // Non-fatal; user can still push with an in-memory token
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin;
      if (!origin.endsWith('.run.app') && !origin.includes('localhost')) {
        return;
      }
      if (event.data?.type === 'GITHUB_OAUTH_SUCCESS') {
        void fetchStatus();
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [fetchStatus]);

  const cleanOwner = username.trim() || DEFAULT_REPO_OWNER;
  const cleanRepo = repoName.trim() || DEFAULT_REPO_NAME;
  const activeRepoUrl =
    pushResult?.repoUrl ||
    `https://github.com/${encodeURIComponent(cleanOwner)}/${encodeURIComponent(cleanRepo)}` ||
    savedRepoUrl;
  const activeWorkflowUrl = `${activeRepoUrl.replace(/\/+$/, '')}/actions`;
  const createRepoUrl = `https://github.com/new?name=${encodeURIComponent(cleanRepo)}`;

  const saveRepoLink = (url: string) => {
    setSavedRepoUrl(url);
    try {
      localStorage.setItem(LAST_REPO_URL_KEY, url);
    } catch {
      // Ignore storage errors
    }
  };

  const handleOAuthConnect = async () => {
    setErrorMsg(null);
    try {
      const res = await fetch('/api/github/auth/url', {
        credentials: 'include',
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        setErrorMsg(data.error || 'Failed to start GitHub OAuth sign-in.');
        return;
      }
      const popup = window.open(
        data.url,
        'github_oauth_popup',
        'width=620,height=720'
      );
      if (!popup) {
        setErrorMsg('Popup was blocked. Please allow popups and retry.');
      }
    } catch {
      setErrorMsg('Unable to initiate GitHub OAuth connection.');
    }
  };

  const handleLogout = async () => {
    setErrorMsg(null);
    try {
      await fetch('/api/github/logout', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'X-Requested-With': 'LineSpecQC',
        },
      });
      setPushResult(null);
      await fetchStatus();
    } catch {
      setErrorMsg('Failed to disconnect GitHub session.');
    }
  };

  const handlePushToGitHub = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedToken = tokenInput.trim();
    if (!trimmedToken && !status?.connected) {
      setErrorMsg(
        'Please paste your GitHub Token (ghp_...) above first, then tap Push Project Files to GitHub.'
      );
      return;
    }

    const targetRepo = repoName.trim();
    if (!targetRepo) {
      setErrorMsg('Please enter a Repository Name (e.g. Royal-Fan).');
      return;
    }

    setPushing(true);
    setErrorMsg(null);
    setPushResult(null);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'LineSpecQC',
      };
      if (trimmedToken) {
        headers['X-GitHub-Token'] = trimmedToken;
      }

      const res = await fetch('/api/github/push', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          owner: username.trim(),
          repo: targetRepo,
          branch: branch.trim() || 'main',
          commitMessage: `Update Defect Note Database (${new Date().toISOString().slice(0, 10)})`,
        }),
      });
      const data = (await res.json()) as PushResult & { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || 'GitHub push failed.');
        return;
      }
      saveRepoLink(data.repoUrl);
      setPushResult({
        commitSha: data.commitSha,
        commitUrl: data.commitUrl,
        repoUrl: data.repoUrl,
        branch: data.branch,
        filesCount: data.filesCount,
        workflowFiles: data.workflowFiles,
      });
    } catch {
      setErrorMsg('Network error while pushing files to GitHub.');
    } finally {
      setPushing(false);
    }
  };

  const handleCopyWorkflow = async () => {
    try {
      await navigator.clipboard.writeText(WORKFLOW_YAML_PREVIEW);
      setCopiedWorkflow(true);
      window.setTimeout(() => setCopiedWorkflow(false), 2000);
    } catch {
      // Clipboard ignored
    }
  };

  const handleCopyCompleteSource = async () => {
    setCopyingSource(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/source/download', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error('Failed to load source text.');
      }
      const text = await res.text();
      await navigator.clipboard.writeText(text);
      setCopiedSource(true);
      window.setTimeout(() => setCopiedSource(false), 2500);
    } catch {
      setErrorMsg('Unable to copy full source text automatically. Use Download .TXT link instead.');
    } finally {
      setCopyingSource(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      {/* Header Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <GitBranch className="h-5 w-5 text-teal-700 shrink-0" />
              <h2 className="font-display text-base font-bold text-slate-900 sm:text-lg">
                GitHub Push &amp; Workflow
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Preview-only · Automatically pushes all files &amp;{' '}
              <span className="font-mono">.github/workflows/ci-android.yml</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={activeWorkflowUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <Workflow className="h-3.5 w-3.5 text-teal-700" />
              <span>Workflow</span>
              <ExternalLink className="h-3 w-3 text-slate-400" />
            </a>
            <a
              href={activeRepoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <span>Repo</span>
              <ExternalLink className="h-3 w-3 text-slate-400" />
            </a>
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="mt-3.5 grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setSubTab('push')}
            className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              subTab === 'push'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Push &amp; Token
          </button>
          <button
            type="button"
            onClick={() => setSubTab('workflow')}
            className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              subTab === 'workflow'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Workflow YAML
          </button>
        </div>
      </div>

      {/* Complete Source Code (.txt) Direct Download Card */}
      <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <FileText className="h-4 w-4 shrink-0 text-blue-700" />
              <span>Complete Source Code (.txt)</span>
            </div>
            <p className="mt-0.5 text-xs text-slate-600">
              Download all app source files, Firebase sync, rules &amp; config in a single text file.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href="/api/source/download"
              download="Defect-Note-Database-Complete-Source.txt"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
            >
              <Download className="h-4 w-4 shrink-0" />
              <span>Download .TXT</span>
            </a>

            <a
              href="/api/source/download?inline=1"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-blue-200 bg-white px-3.5 py-2 text-xs font-semibold text-blue-900 hover:bg-blue-100/60 whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              <span>Open Text</span>
            </a>

            <button
              type="button"
              disabled={copyingSource}
              onClick={() => void handleCopyCompleteSource()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {copiedSource ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-700" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>{copyingSource ? 'Copying...' : 'Copy Text'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {subTab === 'workflow' ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <Play className="h-4 w-4 text-teal-700 shrink-0" />
              <span>
                CI Workflow ({cleanOwner}/{cleanRepo})
              </span>
            </div>
            <p className="mt-1.5 leading-relaxed">
              <span className="font-mono font-semibold">.github/workflows/ci-android.yml</span> is
              automatically uploaded whenever you click{' '}
              <strong>Push Project Files to GitHub</strong>.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <a
                href={activeWorkflowUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
              >
                <Workflow className="h-3.5 w-3.5" />
                <span>Open Actions</span>
                <ExternalLink className="h-3 w-3" />
              </a>
              <button
                type="button"
                onClick={() => void handleCopyWorkflow()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                {copiedWorkflow ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-700" />
                    <span>Copied YAML</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy YAML</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <pre className="max-h-96 overflow-auto rounded-xl border border-slate-200 bg-slate-900 p-4 font-mono text-[11px] leading-relaxed text-slate-100">
            {WORKFLOW_YAML_PREVIEW}
          </pre>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-4">
          {/* Quick Action Buttons matching requested flow */}
          <div className="space-y-2.5">
            <a
              href={CLASSIC_TOKEN_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl bg-slate-950 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-900"
            >
              <span className="flex items-center gap-3 text-left">
                <KeyRound className="h-4 w-4 text-teal-400 shrink-0" />
                <span>1. Create GitHub Token (Auto-Scoped)</span>
              </span>
              <ExternalLink className="h-4 w-4 text-slate-400 shrink-0" />
            </a>

            <a
              href={createRepoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[50px] w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50"
            >
              <span className="flex items-center gap-3 text-left">
                <FolderGit2 className="h-4 w-4 text-teal-700 shrink-0" />
                <span>2. Create New Repo (Optional)</span>
              </span>
              <ExternalLink className="h-4 w-4 text-slate-400 shrink-0" />
            </a>
          </div>

          {status?.connected && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs text-emerald-900">
              <span>
                Connected as <strong className="font-mono">@{status.user?.login}</strong> (
                {status.source === 'oauth' ? 'GitHub OAuth' : 'Server Secret'})
              </span>
              {status.source === 'oauth' && (
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                >
                  <LogOut className="h-3 w-3" />
                  <span>Disconnect</span>
                </button>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
              <span>{errorMsg}</span>
            </div>
          )}

          {pushResult && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-950">
              <div className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                <span>
                  Pushed {pushResult.filesCount} files
                  {pushResult.workflowFiles && pushResult.workflowFiles.length > 0
                    ? ' + GitHub Actions workflow'
                    : ''}{' '}
                  to <span className="font-mono">{cleanOwner}/{cleanRepo}</span> ({pushResult.branch})
                </span>
              </div>
              <p className="mt-1.5 text-[11px] text-emerald-900">
                GitHub Actions is now building <strong>Defect-Note-Database-Android14.apk</strong> (Android
                14 / API 34). Once green (~2-3 min), download the APK from{' '}
                <strong>Actions Artifacts</strong> or <strong>Releases</strong>:
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <a
                  href={`${pushResult.repoUrl}/actions`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-emerald-800 underline"
                >
                  <span>Open Actions (APK)</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href={`${pushResult.repoUrl}/releases`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-emerald-800 underline"
                >
                  <span>Open Releases (APK)</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href={pushResult.commitUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono font-semibold text-emerald-800 underline"
                >
                  <span>Commit {pushResult.commitSha.slice(0, 7)}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href={pushResult.repoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-emerald-800 underline"
                >
                  <span>Open Repo</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          )}

          <form onSubmit={handlePushToGitHub} className="space-y-4">
            <div>
              <label
                htmlFor="gh-username"
                className="block text-xs font-medium text-slate-700"
              >
                GitHub Username (Optional)
              </label>
              <input
                id="gh-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="iimranchughtaii-alt"
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="gh-repo-name"
                className="block text-xs font-medium text-slate-700"
              >
                Repository Name
              </label>
              <input
                id="gh-repo-name"
                type="text"
                required
                value={repoName}
                onChange={(e) => setRepoName(e.target.value)}
                placeholder="Defect-Note-Database"
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="gh-branch-name"
                className="block text-xs font-medium text-slate-700"
              >
                Branch
              </label>
              <input
                id="gh-branch-name"
                type="text"
                required
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="main"
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="gh-token-memory"
                className="block text-xs font-medium text-slate-700"
              >
                GitHub Token (kept only in memory)
              </label>
              <div className="relative mt-1.5">
                <input
                  id="gh-token-memory"
                  type={showToken ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder={
                    status?.connected
                      ? 'Connected via server session (or paste token)'
                      : 'ghp_xxxxxxxxxxxxxxxxxxxx'
                  }
                  className="min-h-[48px] w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-3.5 pr-11 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((prev) => !prev)}
                  aria-label={showToken ? 'Hide token' : 'Show token'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                Make sure <span className="font-mono font-semibold">repo</span> and{' '}
                <span className="font-mono font-semibold">workflow</span> scopes are ticked when
                creating the token.
              </p>
            </div>

            <button
              type="submit"
              disabled={pushing}
              className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
            >
              <UploadCloud className="h-4 w-4 shrink-0" />
              <span>
                {pushing
                  ? 'Pushing Project Files & Workflow...'
                  : 'Push Project Files to GitHub'}
              </span>
            </button>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                Includes <span className="font-mono">.github/workflows/ci-android.yml</span>
              </span>
              {status?.oauthConfigured && !status.connected && (
                <button
                  type="button"
                  onClick={() => void handleOAuthConnect()}
                  className="font-semibold text-teal-700 hover:underline cursor-pointer"
                >
                  Or connect via GitHub OAuth
                </button>
              )}
              {loadingStatus && (
                <span className="inline-flex items-center gap-1">
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  <span>Checking session...</span>
                </span>
              )}
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
