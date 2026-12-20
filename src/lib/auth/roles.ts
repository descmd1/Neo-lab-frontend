import type { Role } from '../api/contract';

/**
 * What each role is called on screen (owner's decision, backend D-073). The API keeps its names:
 * manager is shown as "Admin" and attendant as "Staff".
 */
export const ROLE_LABEL: Record<Role, string> = { owner: 'Owner', manager: 'Admin', attendant: 'Staff' };

export function roleLabel(role: Role | undefined): string {
  return role ? ROLE_LABEL[role] : '';
}
