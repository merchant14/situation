import { ApiError, apiRequest } from "./api";

export type OnboardingStatus = {
  profileExists: boolean;
  preferencesExist: boolean;
};

const cacheDurationMs = 30_000;
const cache = new Map<string, { status: OnboardingStatus; expiresAt: number }>();
const inFlight = new Map<string, Promise<OnboardingStatus>>();
const generations = new Map<string, number>();

async function exists<T>(path: string, token: string): Promise<boolean> {
  try {
    await apiRequest<T>(path, { headers: { Authorization: `Bearer ${token}` } });
    return true;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return false;
    throw error;
  }
}

export function getOnboardingStatus(token: string): Promise<OnboardingStatus> {
  const cached = cache.get(token);
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.status);

  const pending = inFlight.get(token);
  if (pending) return pending;

  const generation = generations.get(token) ?? 0;
  let request: Promise<OnboardingStatus>;
  request = Promise.all([
    exists("/profile/me/", token),
    exists("/preferences/me/", token),
  ])
    .then(([profileExists, preferencesExist]) => {
      const status = { profileExists, preferencesExist };
      if ((generations.get(token) ?? 0) === generation) {
        cache.set(token, { status, expiresAt: Date.now() + cacheDurationMs });
      }
      return status;
    })
    .finally(() => {
      if (inFlight.get(token) === request) inFlight.delete(token);
    });

  inFlight.set(token, request);
  return request;
}

export function invalidateOnboardingStatus(token?: string): void {
  const tokens = token ? [token] : Array.from(new Set([...cache.keys(), ...inFlight.keys()]));
  for (const currentToken of tokens) {
    generations.set(currentToken, (generations.get(currentToken) ?? 0) + 1);
    cache.delete(currentToken);
    inFlight.delete(currentToken);
  }
}
