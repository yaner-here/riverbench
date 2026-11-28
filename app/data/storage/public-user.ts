import type { PublicUser, UserRecord } from './interfaces.ts'

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    subscriptionTier: user.subscriptionTier,
    monthlyHandLimit: user.monthlyHandLimit,
    createdAt: user.createdAt,
  }
}
