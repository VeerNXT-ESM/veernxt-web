/**
 * Enforces a maximum of 2 concurrent logged-in devices per user account.
 * Stores active device slots in Supabase `user_metadata.active_devices`
 * so no extra database migration is required.
 */

const DEVICE_ID_KEY = 'veernxt_device_id_v1';
const MAX_ACTIVE_DEVICES = 2;
const DEVICE_TTL_MS = 24 * 60 * 60 * 1000; // Prune inactive devices after 24h

export function getOrCreateDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID()
        : `dev_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return `dev_${Date.now()}`;
  }
}

function getActiveDevices(user) {
  const raw = user?.user_metadata?.active_devices;
  if (!Array.isArray(raw)) return [];
  const cutoff = Date.now() - DEVICE_TTL_MS;
  return raw.filter((d) => d && typeof d.id === 'string' && Number(d.lastSeen || 0) > cutoff);
}

/**
 * Registers the current device on sign-in.
 * Returns `{ allowed: true }` if within the 2-device cap, or
 * `{ allowed: false, message }` and signs out the new session if 2 other devices are already active.
 */
export async function registerDeviceSession(supabase, user) {
  if (!user) return { allowed: true };
  const deviceId = getOrCreateDeviceId();
  const active = getActiveDevices(user);
  const existingIdx = active.findIndex((d) => d.id === deviceId);

  if (existingIdx === -1 && active.length >= MAX_ACTIVE_DEVICES) {
    await supabase.auth.signOut().catch(() => {});
    return {
      allowed: false,
      message: `Maximum ${MAX_ACTIVE_DEVICES} devices can be logged in at the same time. Please log out from another device and try again.`,
    };
  }

  const now = Date.now();
  const nextDevices = existingIdx >= 0
    ? active.map((d, i) => (i === existingIdx ? { ...d, lastSeen: now } : d))
    : [...active, { id: deviceId, lastSeen: now }];

  try {
    await supabase.auth.updateUser({
      data: { active_devices: nextDevices },
    });
  } catch {
    // Non-fatal metadata sync error
  }

  return { allowed: true };
}

/**
 * Removes the current device slot on logout so another device can log in immediately.
 */
export async function unregisterDeviceSession(supabase) {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) return;
    const deviceId = getOrCreateDeviceId();
    const active = getActiveDevices(user);
    const nextDevices = active.filter((d) => d.id !== deviceId);
    if (nextDevices.length !== active.length) {
      await supabase.auth.updateUser({
        data: { active_devices: nextDevices },
      });
    }
  } catch {
    // Non-fatal
  }
}
