import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response } from 'express';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const WORKSPACE_ROOT = path.resolve(process.cwd());

const EXCLUDED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'dev-dist',
  '.aistudio',
  '.vite',
]);

const EXCLUDED_FILES = new Set([
  '.env',
  '.env.local',
  '.env.development',
  '.env.production',
  'server.js',
  'complete_source_code.txt',
  'bun.lock',
]);

const TEXT_SOURCE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.html',
  '.css',
  '.md',
  '.rules',
  '.yml',
  '.yaml',
  '.svg',
  '.txt',
]);

const MAX_FILE_BYTES = 2 * 1024 * 1024; // 2 MB per file

interface OAuthSession {
  token: string;
  createdAt: number;
}

const oauthSessions = new Map<string, OAuthSession>();

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function appendCookie(res: Response, name: string, value: string, maxAgeSec: number): void {
  const encoded = encodeURIComponent(value);
  res.append(
    'Set-Cookie',
    `${name}=${encoded}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function clearCookie(res: Response, name: string): void {
  res.append(
    'Set-Cookie',
    `${name}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function getAppBaseUrl(req: Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && /^https?:\/\//i.test(envUrl) && !envUrl.includes('MY_APP_URL')) {
    return envUrl.replace(/\/+$/, '');
  }
  const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  const host = (req.get('x-forwarded-host') || req.get('host') || `localhost:${PORT}`)
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

function verifySameOriginMutation(req: Request): boolean {
  const customHeader = req.get('x-requested-with');
  if (customHeader !== 'LineSpecQC') {
    return false;
  }
  const origin = req.get('origin');
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      const expectedHost = (req.get('x-forwarded-host') || req.get('host') || '')
        .split(',')[0]
        .trim();
      if (expectedHost && originHost !== expectedHost) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

function getActiveGitHubToken(req: Request): {
  token: string | null;
  source: 'env' | 'oauth' | 'request' | null;
} {
  const requestToken = req.get('x-github-token')?.trim();
  if (requestToken) {
    return { token: requestToken, source: 'request' };
  }
  const cookies = parseCookies(req.headers.cookie);
  const sid = cookies.gh_sid;
  if (sid) {
    const session = oauthSessions.get(sid);
    if (session?.token) {
      return { token: session.token, source: 'oauth' };
    }
  }
  const envToken = process.env.GITHUB_TOKEN?.trim();
  if (envToken) {
    return { token: envToken, source: 'env' };
  }
  return { token: null, source: null };
}

async function githubFetch(
  endpoint: string,
  token: string,
  init: RequestInit = {}
): Promise<globalThis.Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  headers.set('Accept', 'application/vnd.github+json');
  headers.set('X-GitHub-Api-Version', '2022-11-28');
  headers.set('User-Agent', 'LineSpec-QC-Applet');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(`https://api.github.com${endpoint}`, {
    ...init,
    headers,
  });
}

function collectWorkspaceFiles(
  currentDir: string,
  out: { repoPath: string; contentBase64: string }[]
): void {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const resolved = path.resolve(currentDir, entry.name);
    if (!resolved.startsWith(WORKSPACE_ROOT + path.sep)) continue;

    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      collectWorkspaceFiles(resolved, out);
      continue;
    }

    if (!entry.isFile()) continue;
    if (EXCLUDED_FILES.has(entry.name)) continue;
    if (entry.name.startsWith('.env.') && entry.name !== '.env.example') continue;
    if (entry.name.endsWith('.log')) continue;

    const stat = fs.statSync(resolved);
    if (stat.size > MAX_FILE_BYTES) continue;

    const relPath = path.relative(WORKSPACE_ROOT, resolved).split(path.sep).join('/');
    const contentBase64 = fs.readFileSync(resolved).toString('base64');
    out.push({ repoPath: relPath, contentBase64 });
  }
}

function isValidRepoSegment(value: string): boolean {
  return /^[A-Za-z0-9_.-]{1,100}$/.test(value);
}

function isValidBranchName(value: string): boolean {
  return (
    /^[A-Za-z0-9_./-]{1,120}$/.test(value) &&
    !value.includes('..') &&
    !value.startsWith('/') &&
    !value.endsWith('/')
  );
}

function buildSourceBundleText(): {
  text: string;
  fileCount: number;
  lineCount: number;
} {
  const rawFiles: { repoPath: string; contentBase64: string }[] = [];
  collectWorkspaceFiles(WORKSPACE_ROOT, rawFiles);

  const textFiles = rawFiles
    .filter((f) => {
      if (f.repoPath === 'firebase-applet-config.json') return false;
      const ext = path.extname(f.repoPath).toLowerCase();
      return TEXT_SOURCE_EXTENSIONS.has(ext) || f.repoPath.endsWith('.env.example');
    })
    .sort((a, b) => a.repoPath.localeCompare(b.repoPath));

  const sections: string[] = [
    '================================================================================',
    'DEFECT NOTE DATABASE — ROYAL FAN INDUSTRY',
    'COMPLETE SOURCE CODE BUNDLE',
    '================================================================================',
    `Total Files: ${textFiles.length}`,
    `Generated: ${new Date().toISOString()}`,
    '',
    'TABLE OF CONTENTS:',
  ];

  const decodedFiles = textFiles.map((f) => {
    const content = Buffer.from(f.contentBase64, 'base64').toString('utf8');
    const lines = content.split('\n').length;
    return { path: f.repoPath, content, lines };
  });

  decodedFiles.forEach((f, idx) => {
    sections.push(`  ${String(idx + 1).padStart(2, '0')}. ${f.path} (${f.lines} lines)`);
  });

  for (const f of decodedFiles) {
    sections.push('');
    sections.push('================================================================================');
    sections.push(`FILE: ${f.path}`);
    sections.push('================================================================================');
    sections.push(f.content.endsWith('\n') ? f.content.slice(0, -1) : f.content);
  }

  sections.push('');
  sections.push('================================================================================');
  sections.push(`END OF COMPLETE SOURCE CODE (${decodedFiles.length} FILES)`);
  sections.push('================================================================================');

  const text = sections.join('\n') + '\n';
  return {
    text,
    fileCount: decodedFiles.length,
    lineCount: text.split('\n').length,
  };
}

async function createServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // 0. Download complete source code bundle (.txt)
  app.get('/api/source/download', (req: Request, res: Response) => {
    try {
      const { text, fileCount, lineCount } = buildSourceBundleText();
      const inline = req.query.inline === '1';
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `${inline ? 'inline' : 'attachment'}; filename="Defect-Note-Database-Complete-Source.txt"`
      );
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Source-Files-Count', String(fileCount));
      res.setHeader('X-Source-Lines-Count', String(lineCount));
      res.send(text);
    } catch {
      res.status(500).json({ error: 'Unable to generate source code bundle.' });
    }
  });

  // 1. GitHub connection status & repositories
  app.get('/api/github/status', async (req: Request, res: Response) => {
    const baseUrl = getAppBaseUrl(req);
    const callbackUrl = `${baseUrl}/auth/callback`;
    const oauthConfigured = Boolean(
      process.env.GITHUB_CLIENT_ID?.trim() && process.env.GITHUB_CLIENT_SECRET?.trim()
    );
    const envTokenConfigured = Boolean(process.env.GITHUB_TOKEN?.trim());
    const { token, source } = getActiveGitHubToken(req);

    if (!token) {
      res.json({
        connected: false,
        source: null,
        oauthConfigured,
        envTokenConfigured,
        callbackUrl,
        user: null,
        repos: [],
      });
      return;
    }

    try {
      const userRes = await githubFetch('/user', token);
      if (!userRes.ok) {
        const errData = (await userRes.json().catch(() => ({}))) as { message?: string };
        res.status(200).json({
          connected: false,
          source: null,
          oauthConfigured,
          envTokenConfigured,
          callbackUrl,
          user: null,
          repos: [],
          error: errData.message || `GitHub authentication failed (${userRes.status}).`,
        });
        return;
      }

      const userData = (await userRes.json()) as {
        login: string;
        avatar_url: string;
        html_url: string;
      };

      const reposRes = await githubFetch(
        '/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member',
        token
      );
      const reposRaw = reposRes.ok
        ? ((await reposRes.json()) as {
            id: number;
            name: string;
            full_name: string;
            private: boolean;
            default_branch: string;
            html_url: string;
            owner: { login: string };
          }[])
        : [];

      res.json({
        connected: true,
        source,
        oauthConfigured,
        envTokenConfigured,
        callbackUrl,
        user: {
          login: userData.login,
          avatarUrl: userData.avatar_url,
          profileUrl: userData.html_url,
        },
        repos: reposRaw.map((r) => ({
          id: r.id,
          name: r.name,
          fullName: r.full_name,
          owner: r.owner.login,
          isPrivate: r.private,
          defaultBranch: r.default_branch || 'main',
          htmlUrl: r.html_url,
        })),
      });
    } catch {
      res.status(502).json({
        connected: false,
        source: null,
        oauthConfigured,
        envTokenConfigured,
        callbackUrl,
        user: null,
        repos: [],
        error: 'Unable to reach GitHub API right now.',
      });
    }
  });

  // 2. Construct GitHub OAuth authorization URL
  app.get('/api/github/auth/url', (req: Request, res: Response) => {
    const clientId = process.env.GITHUB_CLIENT_ID?.trim();
    const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      res.status(400).json({
        error: 'GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET are not configured in AI Studio Secrets.',
      });
      return;
    }

    const state = crypto.randomBytes(24).toString('hex');
    appendCookie(res, 'gh_oauth_state', state, 600);

    const redirectUri = `${getAppBaseUrl(req)}/auth/callback`;
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'repo workflow read:user',
      state,
    });

    res.json({
      url: `https://github.com/login/oauth/authorize?${params.toString()}`,
    });
  });

  // 3. GitHub OAuth callback handler (handles trailing slash too)
  const handleOAuthCallback = async (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const cookies = parseCookies(req.headers.cookie);

    if (!code || !state || !cookies.gh_oauth_state || cookies.gh_oauth_state !== state) {
      res.status(400).send(`
        <html><body style="font-family:sans-serif;padding:24px;">
          <p>GitHub sign-in verification failed. Please close this window and try again.</p>
        </body></html>
      `);
      return;
    }

    clearCookie(res, 'gh_oauth_state');

    const clientId = process.env.GITHUB_CLIENT_ID?.trim();
    const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      res.status(500).send('GitHub OAuth credentials missing on server.');
      return;
    }

    try {
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': 'LineSpec-QC-Applet',
        },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: `${getAppBaseUrl(req)}/auth/callback`,
        }),
      });

      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        error_description?: string;
      };

      if (!tokenRes.ok || !tokenJson.access_token) {
        res.status(400).send(`
          <html><body style="font-family:sans-serif;padding:24px;">
            <p>GitHub authorization could not be completed. Close this window and retry.</p>
          </body></html>
        `);
        return;
      }

      const sid = crypto.randomBytes(32).toString('hex');
      oauthSessions.set(sid, {
        token: tokenJson.access_token,
        createdAt: Date.now(),
      });
      appendCookie(res, 'gh_sid', sid, 60 * 60 * 8);

      res.send(`
        <html>
          <body style="font-family:sans-serif;padding:24px;">
            <script>
              if (window.opener) {
                window.opener.postMessage({ type: 'GITHUB_OAUTH_SUCCESS' }, '*');
                window.close();
              } else {
                window.location.href = '/';
              }
            </script>
            <p>GitHub connected. You can close this window.</p>
          </body>
        </html>
      `);
    } catch {
      res.status(502).send('Failed to exchange GitHub OAuth code.');
    }
  };

  app.get(['/auth/callback', '/auth/callback/'], handleOAuthCallback);

  // 4. Disconnect OAuth session
  app.post('/api/github/logout', (req: Request, res: Response) => {
    if (!verifySameOriginMutation(req)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.gh_sid) {
      oauthSessions.delete(cookies.gh_sid);
    }
    clearCookie(res, 'gh_sid');
    res.json({ ok: true });
  });

  // 5. Create new GitHub repository
  app.post('/api/github/repos', async (req: Request, res: Response) => {
    if (!verifySameOriginMutation(req)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const { token } = getActiveGitHubToken(req);
    if (!token) {
      res.status(401).json({ error: 'Not authenticated with GitHub.' });
      return;
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const isPrivate = Boolean(req.body?.isPrivate);
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 200) : '';

    if (!isValidRepoSegment(name)) {
      res.status(400).json({
        error: 'Repository name may only contain letters, numbers, dots, underscores, and hyphens.',
      });
      return;
    }

    try {
      const ghRes = await githubFetch('/user/repos', token, {
        method: 'POST',
        body: JSON.stringify({
          name,
          private: isPrivate,
          description: description || 'Defect Note Database — Royal Fan Industry Cloud QC PWA',
          auto_init: true,
        }),
      });
      const data = (await ghRes.json()) as {
        id?: number;
        name?: string;
        full_name?: string;
        private?: boolean;
        default_branch?: string;
        html_url?: string;
        owner?: { login: string };
        message?: string;
      };

      if (!ghRes.ok || !data.name || !data.owner?.login) {
        res.status(ghRes.status).json({
          error: data.message || 'Could not create GitHub repository.',
        });
        return;
      }

      res.json({
        repo: {
          id: data.id,
          name: data.name,
          fullName: data.full_name,
          owner: data.owner.login,
          isPrivate: Boolean(data.private),
          defaultBranch: data.default_branch || 'main',
          htmlUrl: data.html_url,
        },
      });
    } catch {
      res.status(502).json({ error: 'Failed to contact GitHub while creating repository.' });
    }
  });

  // 6. Push workspace files atomically to GitHub via Git Data API
  app.post('/api/github/push', async (req: Request, res: Response) => {
    if (!verifySameOriginMutation(req)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const { token } = getActiveGitHubToken(req);
    if (!token) {
      res.status(401).json({ error: 'Not authenticated with GitHub.' });
      return;
    }

    let owner = typeof req.body?.owner === 'string' ? req.body.owner.trim() : '';
    const repo = typeof req.body?.repo === 'string' ? req.body.repo.trim() : '';
    const branch = typeof req.body?.branch === 'string' ? req.body.branch.trim() : 'main';
    const commitMessage =
      typeof req.body?.commitMessage === 'string' && req.body.commitMessage.trim()
        ? req.body.commitMessage.trim().slice(0, 200)
        : `Update Defect Note Database (${new Date().toISOString().slice(0, 10)})`;

    if (!owner) {
      try {
        const userRes = await githubFetch('/user', token);
        if (userRes.ok) {
          const userData = (await userRes.json()) as { login?: string };
          owner = userData.login?.trim() || '';
        }
      } catch {
        // Handled below
      }
    }

    if (!isValidRepoSegment(owner) || !isValidRepoSegment(repo)) {
      res.status(400).json({ error: 'Invalid repository owner or name.' });
      return;
    }
    if (!isValidBranchName(branch)) {
      res.status(400).json({ error: 'Invalid branch name.' });
      return;
    }

    const repoPathPrefix = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

    try {
      const files: { repoPath: string; contentBase64: string }[] = [];
      collectWorkspaceFiles(WORKSPACE_ROOT, files);

      if (files.length === 0) {
        res.status(400).json({ error: 'No workspace files found to push.' });
        return;
      }

      // Check repository and whether target branch exists
      const repoInfoRes = await githubFetch(repoPathPrefix, token);
      if (!repoInfoRes.ok) {
        const errData = (await repoInfoRes.json().catch(() => ({}))) as { message?: string };
        res.status(repoInfoRes.status).json({
          error:
            repoInfoRes.status === 404
              ? `Repository ${owner}/${repo} not found or token lacks repo access. Create it first or check the name.`
              : errData.message || 'Target repository not found or inaccessible.',
        });
        return;
      }
      const repoInfo = (await repoInfoRes.json()) as {
        default_branch: string;
        html_url: string;
        size: number;
      };

      let refRes = await githubFetch(
        `${repoPathPrefix}/git/ref/heads/${encodeURIComponent(branch)}`,
        token
      );
      let branchExists = refRes.ok;

      // If branch doesn't exist, check default branch or initialize an empty repository
      if (!branchExists) {
        const defaultRefRes = await githubFetch(
          `${repoPathPrefix}/git/ref/heads/${encodeURIComponent(repoInfo.default_branch || 'main')}`,
          token
        );

        if (!defaultRefRes.ok) {
          // Completely empty repo: seed initial commit via Contents API so Git Data API works
          const readmeContent = Buffer.from(
            '# Defect Note Database — Royal Fan Industry\n\nCloud-synced quality control defect notes database, validation, and Excel export PWA.\n'
          ).toString('base64');
          const initRes = await githubFetch(`${repoPathPrefix}/contents/README.md`, token, {
            method: 'PUT',
            body: JSON.stringify({
              message: 'Initialize repository',
              content: readmeContent,
              branch,
            }),
          });
          if (!initRes.ok) {
            const errData = (await initRes.json().catch(() => ({}))) as { message?: string };
            res.status(initRes.status).json({
              error: errData.message || 'Failed to initialize empty repository.',
            });
            return;
          }
          refRes = await githubFetch(
            `${repoPathPrefix}/git/ref/heads/${encodeURIComponent(branch)}`,
            token
          );
          branchExists = refRes.ok;
        } else {
          refRes = defaultRefRes;
        }
      }

      if (!refRes.ok) {
        res.status(500).json({ error: 'Could not resolve base branch reference on GitHub.' });
        return;
      }

      const refData = (await refRes.json()) as { object: { sha: string } };
      const parentCommitSha = refData.object.sha;

      const parentCommitRes = await githubFetch(
        `${repoPathPrefix}/git/commits/${encodeURIComponent(parentCommitSha)}`,
        token
      );
      if (!parentCommitRes.ok) {
        res.status(500).json({ error: 'Could not read parent commit from GitHub.' });
        return;
      }
      const parentCommit = (await parentCommitRes.json()) as { tree: { sha: string } };

      // Upload blobs in small batches
      const treeEntries: {
        path: string;
        mode: '100644';
        type: 'blob';
        sha: string;
      }[] = [];

      const BATCH_SIZE = 6;
      for (let i = 0; i < files.length; i += BATCH_SIZE) {
        const batch = files.slice(i, i + BATCH_SIZE);
        const results = await Promise.all(
          batch.map(async (f) => {
            const blobRes = await githubFetch(`${repoPathPrefix}/git/blobs`, token, {
              method: 'POST',
              body: JSON.stringify({
                content: f.contentBase64,
                encoding: 'base64',
              }),
            });
            if (!blobRes.ok) {
              const errData = (await blobRes.json().catch(() => ({}))) as { message?: string };
              throw new Error(errData.message || `Failed to upload ${f.repoPath}`);
            }
            const blobJson = (await blobRes.json()) as { sha: string };
            return {
              path: f.repoPath,
              mode: '100644' as const,
              type: 'blob' as const,
              sha: blobJson.sha,
            };
          })
        );
        treeEntries.push(...results);
      }

      // Create Git tree
      const treeRes = await githubFetch(`${repoPathPrefix}/git/trees`, token, {
        method: 'POST',
        body: JSON.stringify({
          base_tree: parentCommit.tree.sha,
          tree: treeEntries,
        }),
      });
      if (!treeRes.ok) {
        const errData = (await treeRes.json().catch(() => ({}))) as { message?: string };
        res.status(treeRes.status).json({ error: errData.message || 'Failed to create Git tree.' });
        return;
      }
      const treeJson = (await treeRes.json()) as { sha: string };

      // Create commit
      const commitRes = await githubFetch(`${repoPathPrefix}/git/commits`, token, {
        method: 'POST',
        body: JSON.stringify({
          message: commitMessage,
          tree: treeJson.sha,
          parents: [parentCommitSha],
        }),
      });
      if (!commitRes.ok) {
        const errData = (await commitRes.json().catch(() => ({}))) as { message?: string };
        res.status(commitRes.status).json({ error: errData.message || 'Failed to create commit.' });
        return;
      }
      const commitJson = (await commitRes.json()) as { sha: string; html_url: string };

      // Update or create target branch ref
      if (branchExists) {
        const updateRefRes = await githubFetch(
          `${repoPathPrefix}/git/refs/heads/${encodeURIComponent(branch)}`,
          token,
          {
            method: 'PATCH',
            body: JSON.stringify({ sha: commitJson.sha, force: false }),
          }
        );
        if (!updateRefRes.ok) {
          const errData = (await updateRefRes.json().catch(() => ({}))) as { message?: string };
          const msg = errData.message || 'Failed to update branch reference.';
          res.status(updateRefRes.status).json({
            error: msg.toLowerCase().includes('workflow')
              ? `${msg} — Please make sure your GITHUB_TOKEN has both "repo" and "workflow" scopes enabled.`
              : msg,
          });
          return;
        }
      } else {
        const createRefRes = await githubFetch(`${repoPathPrefix}/git/refs`, token, {
          method: 'POST',
          body: JSON.stringify({
            ref: `refs/heads/${branch}`,
            sha: commitJson.sha,
          }),
        });
        if (!createRefRes.ok) {
          const errData = (await createRefRes.json().catch(() => ({}))) as { message?: string };
          const msg = errData.message || 'Failed to create branch reference.';
          res.status(createRefRes.status).json({
            error: msg.toLowerCase().includes('workflow')
              ? `${msg} — Please make sure your GITHUB_TOKEN has both "repo" and "workflow" scopes enabled.`
              : msg,
          });
          return;
        }
      }

      const workflowFiles = files
        .map((f) => f.repoPath)
        .filter((p) => p.startsWith('.github/workflows/'));

      res.json({
        ok: true,
        commitSha: commitJson.sha,
        commitUrl: commitJson.html_url,
        repoUrl: repoInfo.html_url,
        branch,
        filesCount: files.length,
        workflowFiles,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'GitHub push failed.';
      res.status(502).json({ error: msg });
    }
  });

  // Vite middleware in dev, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        ...(hmrDisabled ? { hmr: false } : { hmr: { server: httpServer } }),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(WORKSPACE_ROOT, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Defect Note Database server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
