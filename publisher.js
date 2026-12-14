import { repository, branch } from './site-config.js';

const contentPath = 'contents/content/site.json';
const maxContentBytes = 8 * 1024 * 1024;
const blobId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i;

function failure(code, message, status) {
  return Object.assign(new Error(message), { code, status });
}

function checkSize(size) {
  if (!Number.isSafeInteger(size) || size < 0) {
    throw failure('FORMAT', 'GitHub 返回的文件大小无效。请重新连接仓库。');
  }
  if (size > maxContentBytes) {
    throw failure('TOO_LARGE', '单次发布的内容文件上限是 8 MiB。请缩小图片，或将图片存入仓库 assets 目录后使用相对路径。');
  }
}

function checkRows(rows) {
  const ids = new Set();
  if (!Array.isArray(rows) || !rows.every(row => {
    if (!row || typeof row.id !== 'string' || !row.id || ids.has(row.id) ||
        !Number.isInteger(row.section) || typeof row.title !== 'string') return false;
    ids.add(row.id);
    return true;
  })) {
    throw failure('FORMAT', '内容文件格式不正确。请核对栏目、标题及条目标识。');
  }
}

function encodeBase64(bytes) {
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 32768) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
  }
  return btoa(chunks.join(''));
}

async function request(token, path, body) {
  if (globalThis.location?.protocol !== 'https:') {
    throw failure('HTTPS', '请在使用 HTTPS 的管理页连接 GitHub。');
  }
  if (typeof token !== 'string' || !token.trim() || /\s/.test(token.trim())) {
    throw failure('AUTH', '请填写有效的 GitHub 访问令牌。');
  }
  if (!/^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9._-]*$/i.test(repository) ||
      typeof branch !== 'string' || !branch.trim()) {
    throw failure('CONFIG', '网站尚未配置用于发布内容的 GitHub 仓库或分支。');
  }
  const url = 'https://api.github.com/repos/' + repository + (path ? '/' + path : '');
  const headers = {
    Accept: path.startsWith(contentPath + '?') ? 'application/vnd.github.object+json' : 'application/vnd.github+json',
    Authorization: 'Bearer ' + token.trim(),
    'X-GitHub-Api-Version': '2026-03-10'
  };
  if (body) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(url, {
      method: body ? 'PUT' : 'GET',
      headers,
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: globalThis.AbortSignal?.timeout?.(45000)
    });
  } catch {
    if (body) throw failure('UNKNOWN_RESULT', '连接中断，无法确认提交结果。请先重新连接，核对仓库中的版本。');
    throw failure('NETWORK', '暂时无法连接 GitHub，请检查网络后重试。');
  }
  if (!response.ok) {
    const status = response.status;
    if (status === 401) throw failure('AUTH', '令牌无效或已过期，请重新连接。', status);
    if (status === 429 || (status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) {
      throw failure('RATE_LIMIT', '已达到 GitHub 请求次数限制，请稍后再试。', status);
    }
    if (status === 403) throw failure('FORBIDDEN', 'GitHub 拒绝了请求。请确认令牌已获准访问此仓库，发布需要 Contents 读写权限及目标分支写入权限。', status);
    if (status === 404) throw failure('NOT_FOUND', '无法读取目标仓库、分支或内容文件。请核对网站配置及令牌的仓库范围。', status);
    if (status === 409) throw failure('CONFLICT', '仓库版本已改变。请先核对最新版并合并草稿后再发布。', status);
    if (status === 422) {
      throw failure('REJECTED', 'GitHub 未接受此次提交。请核对远端版本、分支保护和仓库写入规则。', status);
    }
    if (body && status >= 500) throw failure('UNKNOWN_RESULT', 'GitHub 服务暂时异常。请重新连接并核对本次发布是否已提交。', status);
    throw failure('API_ERROR', 'GitHub 请求失败（HTTP ' + status + '）。', status);
  }
  try {
    return await response.json();
  } catch {
    if (body) throw failure('UNKNOWN_RESULT', 'GitHub 响应不完整。请重新连接，核对仓库中的版本。');
    throw failure('FORMAT', 'GitHub 响应不完整。请重新连接仓库。');
  }
}

export async function login(token) {
  const repo = await request(token, '');
  if (repo?.full_name?.toLowerCase() !== repository.toLowerCase() || repo.permissions?.push !== true) {
    throw failure('FORBIDDEN', '此账号没有实验室仓库的写入权限，请使用管理员令牌。');
  }
  return connect(token);
}

export async function connect(token) {
  const meta = await request(token, contentPath + '?ref=' + encodeURIComponent(branch));
  if (!meta || meta.type !== 'file' || !blobId.test(meta.sha)) {
    throw failure('FORMAT', '没有找到可编辑的 content/site.json 文件。');
  }
  checkSize(meta.size);
  // Above 1 MiB, the contents endpoint can omit the payload. Pin the second read
  // to the first response's immutable blob so that the rows and SHA stay paired.
  const blob = meta.encoding === 'base64' ? meta : await request(token, 'git/blobs/' + meta.sha);
  if (!blob || blob.sha !== meta.sha || blob.encoding !== 'base64' ||
      typeof blob.content !== 'string' || blob.size !== meta.size) {
    throw failure('FORMAT', 'GitHub 返回的内容与文件版本不一致。请重新连接。');
  }
  let rows;
  try {
    const binary = atob(blob.content);
    if (binary.length !== meta.size) throw new Error('length');
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    rows = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw failure('FORMAT', '内容文件无法完整读取，请核对仓库中的 UTF-8 JSON 文件。');
  }
  checkRows(rows);
  return { rows, sha: meta.sha };
}

export async function publish(token, draftRows, expectedSha) {
  if (!blobId.test(expectedSha)) {
    throw failure('CONFLICT', '本地草稿缺少已核对的仓库版本。请先重新连接。');
  }
  checkRows(draftRows);
  const bytes = new TextEncoder().encode(JSON.stringify(draftRows, null, 2) + '\n');
  checkSize(bytes.length);
  // GitHub compares this exact blob SHA before replacing the file on the branch.
  const result = await request(token, contentPath, {
    message: '更新实验室网站内容',
    branch,
    sha: expectedSha,
    content: encodeBase64(bytes)
  });
  if (!blobId.test(result?.content?.sha)) {
    throw failure('UNKNOWN_RESULT', 'GitHub 已响应，但未返回文件版本。请重新连接并核对本次发布。');
  }
  return { sha: result.content.sha };
}
