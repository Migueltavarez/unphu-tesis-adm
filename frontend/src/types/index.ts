// ─── Enums ───────────────────────────────────────────────────

export type UserRole = 'STUDENT' | 'ADVISOR' | 'COORDINATOR' | 'ADMIN' | 'EVALUATOR' | 'DIRECTOR' | 'REGISTRO' | 'COBROS' | 'CAJA' | 'JURADO';
export type WorkType = 'TESIS' | 'MONOGRAFICO';
export type PaymentStatus = 'PENDING' | 'SUBMITTED' | 'CONFIRMED' | 'REJECTED';
export type AdvanceStatus = 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'NEEDS_REVISION';
export type DocumentType = 'PROPOSAL' | 'RECEIPT' | 'DRAFT' | 'FINAL_WORK' | 'PRESENTATION' | 'CERTIFICATE' | 'OTHER';

export type ThesisStatus =
  | 'POSTULATION'
  | 'ACADEMIC_VALIDATION'
  | 'PROPOSAL_FORM'
  | 'PROPOSAL_REVIEW'
  | 'PROPOSAL_APPROVED'
  | 'REGISTRO_PROCESSING'
  | 'REGISTERED'
  | 'COBROS_PROCESSING'
  | 'CAJA_PENDING'
  | 'PAYMENT_CONFIRMED'
  | 'FACULTY_MEETING'
  | 'DRAFT_IN_PROGRESS'
  | 'DRAFT_UNDER_REVIEW'
  | 'DRAFT_APPROVED'
  | 'ADVISOR_ASSIGNED'
  | 'WORK_STARTED'
  | 'IN_DEVELOPMENT'
  | 'ADVANCES_SUBMITTED'
  | 'ADVISOR_FEEDBACK'
  | 'WORK_COMPLETED'
  | 'PRESENTATION_SCHEDULED'
  | 'PRESENTATION_DONE'
  | 'GRADED'
  | 'APPROVED'
  | 'PUBLISHED'
  | 'REJECTED'
  | 'PENDING_PAYMENT';

// ─── Modelos ─────────────────────────────────────────────────

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string;
  role: UserRole;
  emailVerified: boolean;
  lastLogin?: string;
  createdAt: string;
  student?: Student;
  advisor?: Advisor;
}

export interface Career {
  id: string;
  name: string;
  code: string;
  description?: string;
  isActive: boolean;
  _count?: { students: number; thesisWorks: number };
}

export interface Student {
  id: string;
  userId: string;
  matricula: string;
  careerId: string;
  career?: Career;
  enrollmentYear: number;
  creditsApproved: number;
  gpa?: number;
  isEligible: boolean;
  user?: Pick<User, 'firstName' | 'lastName' | 'email' | 'phone'>;
  thesisWorks?: ThesisWork[];
}

export interface Advisor {
  id: string;
  userId: string;
  department?: string;
  specialties: string[];
  maxWorkload: number;
  user?: Pick<User, 'firstName' | 'lastName' | 'email'>;
}

// Semáforo de seguimiento (calculado en el servidor a partir de la actividad).
export type RiskLevel = 'GREEN' | 'YELLOW' | 'RED' | 'BLACK';

export interface ThesisRisk {
  level: RiskLevel;
  reasons: string[];
  lastActivityAt: string;
  daysInactive: number;
}

// Prórrogas
export type ExtensionStatus = 'PENDING_ADVISOR' | 'PENDING_COORDINATOR' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface ExtensionRequestItem {
  id: string;
  days: number;
  approvedDays: number | null;
  reason: string;
  status: ExtensionStatus;
  document: { id: string; name: string } | null;
  advisorNote: string | null;
  advisorDecidedAt: string | null;
  coordinatorNote: string | null;
  coordinatorDecidedAt: string | null;
  createdAt: string;
  escalated: boolean;
  waitingDays: number | null;
  can: { cancel: boolean; advisorDecide: boolean; coordinatorDecide: boolean };
}

export interface ExtensionList {
  canRequest: boolean;
  requestBlockedReason: string | null;
  approvedDays: number;
  rules: { minDays: number; maxDays: number; minReason: number };
  items: ExtensionRequestItem[];
}

export interface PendingExtension {
  id: string;
  days: number;
  status: ExtensionStatus;
  createdAt: string;
  escalated: boolean;
  work: ThesisWork;
}

export interface AdvisorChangeEntry {
  id: string;
  reason: string;
  createdAt: string;
  fromAdvisorId: string | null;
  toAdvisorId: string;
  fromAdvisor: { user: { firstName: string; lastName: string } } | null;
  toAdvisor: { user: { firstName: string; lastName: string } };
}

// Retroalimentación tipo checklist
export type FeedbackSeverity = 'MINOR' | 'MAJOR' | 'BLOCKING';
export type FeedbackCategory = 'CONTENT' | 'METHODOLOGY' | 'STRUCTURE' | 'WRITING' | 'FORMAT' | 'REFERENCES' | 'OTHER';
export type FeedbackStatus = 'OPEN' | 'RESOLVED' | 'VERIFIED';

export interface FeedbackItemInput {
  category: FeedbackCategory;
  severity: FeedbackSeverity;
  text: string;
  location?: string;
}

export interface FeedbackItem extends FeedbackItemInput {
  id: string;
  status: FeedbackStatus;
  studentNote: string | null;
  advisorNote: string | null;
  reopenCount: number;
  createdAt: string;
  resolvedAt: string | null;
  verifiedAt: string | null;
  author: { firstName: string; lastName: string };
  advance: { id: string; version: number; title: string } | null;
  canResolve: boolean;
  canVerify: boolean;
  canReopen: boolean;
  canDelete: boolean;
}

export interface FeedbackList {
  summary: { total: number; open: number; resolved: number; verified: number; blockingOpen: number };
  items: FeedbackItem[];
}

// Plan de hitos por programa
export type MilestoneState = 'DONE' | 'OVERDUE' | 'DUE_SOON' | 'PENDING';

export interface WorkMilestone {
  id: string;
  name: string;
  description?: string | null;
  order: number;
  dueDate: string;
  required: boolean;
  completesAtStatus: ThesisStatus | null;
  auto: boolean;
  state: MilestoneState;
  implicit: boolean;
  daysToDue: number;
  completedAt: string | null;
  canComplete: boolean;
  canReopen: boolean;
}

export interface WorkMilestones {
  startDate: string;
  total: number;
  done: number;
  next: WorkMilestone | null;
  milestones: WorkMilestone[];
  extensionDays?: number;
}

export interface MilestoneTemplate {
  id?: string;
  name: string;
  description?: string | null;
  daysFromStart: number;
  required: boolean;
  completesAtStatus: ThesisStatus | null;
}

export interface MilestonePlan {
  career: { id: string; name: string; code: string; expectedMonths: number; maxMonths: number };
  milestones: (MilestoneTemplate & { id: string; order: number })[];
  activeWorks: number;
}

export interface ThesisWork {
  id: string;
  studentId: string;
  advisorId?: string;
  careerId: string;
  title: string;
  type: WorkType;
  status: ThesisStatus;
  abstract?: string;
  keywords: string[];
  year?: number;
  submittedAt: string;
  approvedAt?: string;
  publishedAt?: string;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
  student?: Student;
  advisor?: Advisor;
  career?: Career;
  payment?: Payment;
  draft?: Draft;
  advances?: Advance[];
  documents?: Document[];
  presentation?: Presentation;
  grades?: Grade[];
  statusHistory?: StatusHistory[];
  _count?: { advances: number; documents: number };
  risk?: ThesisRisk | null;
}

export interface Payment {
  id: string;
  thesisWorkId: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  receiptUrl?: string;
  receiptFileName?: string;
  confirmedAt?: string;
  rejectionReason?: string;
  notes?: string;
  createdAt: string;
}

export interface Draft {
  id: string;
  thesisWorkId: string;
  title: string;
  introduction?: string;
  justification?: string;
  objectives?: string;
  methodology?: string;
  timeline?: string;
  bibliography?: string;
  fileUrl?: string;
  fileName?: string;
  version: number;
  approvedAt?: string;
  rejectionReason?: string;
}

export interface Advance {
  id: string;
  thesisWorkId: string;
  version: number;
  title: string;
  description: string;
  fileUrl?: string;
  fileName?: string;
  status: AdvanceStatus;
  submittedAt: string;
  reviewedAt?: string;
  comments?: AdvanceComment[];
}

export interface AdvanceComment {
  id: string;
  advanceId: string;
  authorId: string;
  content: string;
  createdAt: string;
}

export interface Presentation {
  id: string;
  thesisWorkId: string;
  scheduledAt: string;
  location?: string;
  virtualLink?: string;
  juryMembers: string[];
  jurors?: { userId: string }[];
  completed: boolean;
  completedAt?: string;
  grades?: Grade[];
}

export interface Grade {
  id: string;
  evaluatorName: string;
  writtenGrade?: number;
  oralGrade?: number;
  finalGrade?: number;
  approved?: boolean;
  observations?: string;
}

export interface Document {
  id: string;
  type: DocumentType;
  name: string;
  fileUrl: string;
  fileSize?: number;
  mimeType?: string;
  isPublic: boolean;
  createdAt: string;
}

export interface StatusHistory {
  id: string;
  fromStatus?: ThesisStatus;
  toStatus: ThesisStatus;
  notes?: string;
  createdAt: string;
}

export interface Notification {
  id: string;
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  createdAt: string;
  metadata?: any;
}

// ─── API helpers ──────────────────────────────────────────────

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface AuthResponse {
  user: User;
  accessToken: string;
  refreshToken: string;
}

// ─── Flujo, documentos y agenda ──────────────────────────────

export interface Transition {
  to: ThesisStatus;
  label: string;
  tone: 'primary' | 'warning' | 'danger';
  requiresReason: boolean;
  /** La decide otro rol; Coordinación solo interviene para destrabar. */
  exceptional: boolean;
  missing: string[];
}

type Person = { id: string; firstName: string; lastName: string; role: UserRole };

export interface WorkDocument {
  id: string;
  type: DocumentType;
  name: string;
  version: number;
  changeNote?: string | null;
  fileSize?: number | null;
  createdAt: string;
  uploadedById: string;
  uploadedBy: Person | null;
  reviewStatus: 'PENDING' | 'APPROVED' | 'CHANGES_REQUESTED';
  reviewNote?: string | null;
  reviewedBy: Person | null;
  isPublic: boolean;
  commentCount: number;
  canReview: boolean;
  previous: WorkDocument[];
}

export interface WorkDocuments {
  items: WorkDocument[];
  required: { type: DocumentType; label: string; hint: string; state: 'UPCOMING' | 'MISSING' | 'IN_REVIEW' | 'CHANGES_REQUESTED' | 'DONE' }[];
  uploadTypes: DocumentType[];
}

export interface TimelineEvent {
  id: string;
  kind: 'status' | 'document' | 'advance' | 'meeting' | 'defense' | 'payment' | 'advisor' | 'extension';
  at: string;
  title: string;
  detail?: string | null;
  actor?: string | null;
}

export interface AgendaEvent {
  id: string;
  kind: 'meeting' | 'defense' | 'milestone';
  at: string;
  allDay: boolean;
  done: boolean;
  title: string;
  location: string | null;
  link: string | null;
  thesisWorkId: string;
  workTitle: string;
  student: string | null;
}

export interface ProcessInsights {
  stages: { status: ThesisStatus; waitingOn: UserRole[]; completed: number; averageDays: number | null; current: number; oldestDays: number | null }[];
  advisors: { id: string; name: string; active: number; max: number; pendingReviews: number; oldestPendingDays: number | null }[];
  recent: { id: string; at: string; status: ThesisStatus; actor: string | null; thesisWorkId: string; title: string; student: string | null }[];
}

export interface AvailabilitySlot {
  /** Lunes = 1, domingo = 7 */
  day: number;
  from: string;
  to: string;
}

export interface Meeting {
  id: string;
  scheduledAt: string;
  location: string | null;
  virtualLink: string | null;
  agenda: string | null;
  reply: string | null;
  completed: boolean;
  status: 'REQUESTED' | 'CONFIRMED' | 'DECLINED' | 'CANCELLED';
}
