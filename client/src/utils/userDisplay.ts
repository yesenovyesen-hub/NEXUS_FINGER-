export function formatUserDisplayName(
  name?: string | null,
  opts?: { email?: string | null; globalRole?: string | null }
): string {
  const trimmed = (name || '').trim();
  if (trimmed.toLowerCase() === 'вы') {
    return 'Admin';
  }
  if (!trimmed && opts?.email?.toLowerCase() === 'admin@nexus.local') {
    return 'Admin';
  }
  return trimmed;
}

export function formatUserInitials(initials?: string | null, name?: string | null): string {
  const trimmedName = (name || '').trim().toLowerCase();
  const trimmedInitials = (initials || '').trim().toUpperCase();
  if (trimmedName === 'вы' || trimmedInitials === 'ВЫ') {
    return 'AD';
  }
  return trimmedInitials || 'NX';
}
