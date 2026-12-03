export type AccessReviewCampaignStatus = 'in_progress' | 'completed'
export type AccessReviewDecision = 'retain' | 'revoke_recommended'
export type AccessReviewRemediationStatus =
  | 'not_required'
  | 'required'
  | 'completed'
export type AccessReviewPermissionSource =
  | 'role'
  | 'direct'
  | 'role_and_direct'

export interface AccessReviewCampaignSummary {
  id: string
  title: string
  status: AccessReviewCampaignStatus
  totalItems: number
  completedItems: number
  dueAt?: string | null
  createdBy?: string
  creatorName?: string
  createdAt?: string
  completedAt?: string | null
}

export interface AccessReviewCampaign extends AccessReviewCampaignSummary {
  dueAt: string | null
  createdBy: string
  creatorName: string
  createdAt: string
  completedAt: string | null
}

export interface AccessReviewItem {
  id: string
  targetUserId: string
  targetUserName: string
  targetUserEmail: string
  roleName: string
  permissionId: string
  permissionName: string
  permissionDescription: string
  permissionResource: string
  permissionAction: string
  permissionSource: AccessReviewPermissionSource
  decision: AccessReviewDecision | null
  reason: string | null
  reviewerId: string | null
  reviewerName: string | null
  decidedAt: string | null
  remediationStatus: AccessReviewRemediationStatus | null
  remediationCompletedAt: string | null
}

export interface AccessReviewCampaignDetail extends AccessReviewCampaign {
  items: AccessReviewItem[]
}
