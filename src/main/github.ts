import { execFile } from 'node:child_process'
import type { GithubConnection } from '@shared/ipc'

const API = 'https://api.github.com'

/**
 * The token of the GitHub CLI (`gh auth login`), if it is installed and signed in.
 * Lets people who already use `gh` connect GitHub with one click instead of creating a token.
 */
export function ghCliToken(): Promise<string | undefined> {
  return new Promise((resolve) => {
    // Ask for the github.com login only: with GH_HOST set to a company server, a bare
    // `gh auth token` would hand over that server's token, which must not go to api.github.com.
    const args = ['auth', 'token', '--hostname', 'github.com']
    execFile('gh', args, { timeout: 10_000, windowsHide: true }, (error, stdout) => {
      const token = stdout.trim()
      resolve(error || !token ? undefined : token)
    })
  })
}

async function get<T>(
  path: string,
  token: string
): Promise<{ status: number; rateLimited: boolean; body?: T }> {
  const response = await fetch(`${API}${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Quoba'
    },
    signal: AbortSignal.timeout(15_000)
  })
  // GitHub answers 403 (or 429) with no requests left when a valid token hits the rate limit.
  const rateLimited =
    response.status === 429 ||
    (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')
  return {
    status: response.status,
    rateLimited,
    body: response.ok ? ((await response.json()) as T) : undefined
  }
}

/** Checks a token and lists the repositories it can read, most recently pushed first. */
export async function describeAccount(token: string, via: 'gh' | 'token'): Promise<GithubConnection> {
  try {
    const user = await get<{ login: string }>('/user', token)
    if (user.rateLimited) return { status: 'rate-limited' }
    if (user.status === 401 || user.status === 403) return { status: 'invalid-token' }
    if (!user.body) return { status: 'network' }
    const repos: string[] = []
    // Three pages (300 repositories) is plenty to pick from; others can be typed in by name.
    for (let page = 1; page <= 3; page += 1) {
      const result = await get<{ full_name: string }[]>(
        `/user/repos?per_page=100&sort=pushed&page=${page}`,
        token
      )
      // A failed page is an error, not an empty list: say so instead of showing a partial list.
      if (result.rateLimited) return { status: 'rate-limited' }
      if (!result.body) return { status: 'network' }
      repos.push(...result.body.map((repo) => repo.full_name))
      if (result.body.length < 100) break
    }
    return { status: 'connected', login: user.body.login, repos, via }
  } catch {
    return { status: 'network' }
  }
}
