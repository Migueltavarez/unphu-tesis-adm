import axios from 'axios';
import Cookies from 'js-cookie';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api/v1';

export const api = axios.create({
  baseURL: API_URL,
  headers: { 'Content-Type': 'application/json' },
});

// Adjuntar token JWT en cada request
api.interceptors.request.use((config) => {
  const token = Cookies.get('accessToken');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// `secure` exige HTTPS: en una instalación por HTTP dentro de la red el
// navegador descartaría la cookie y nadie podría entrar.
const cookieOptions = () => ({ sameSite: 'strict' as const, secure: window.location.protocol === 'https:' });

// La cookie dura más que el token: pasados 7 días sin entrar hay que iniciar sesión.
export function saveSession(tokens: { accessToken: string; refreshToken?: string }) {
  Cookies.set('accessToken', tokens.accessToken, { ...cookieOptions(), expires: 7 });
  if (tokens.refreshToken) Cookies.set('refreshToken', tokens.refreshToken, { ...cookieOptions(), expires: 30 });
}

export function clearSession() {
  Cookies.remove('accessToken');
  Cookies.remove('refreshToken');
}

// Varias peticiones pueden vencer a la vez: comparten una sola renovación.
let refreshing: Promise<string> | null = null;
function renewSession(): Promise<string> {
  refreshing ??= axios
    .post(`${API_URL}/auth/refresh`, { refreshToken: Cookies.get('refreshToken') })
    .then(({ data }) => { saveSession(data); return data.accessToken as string; })
    .finally(() => { refreshing = null; });
  return refreshing;
}

/**
 * Token vigente para lo que no pasa por axios (avisos, edición en vivo, asistente).
 * Lo renueva si vence en menos de 30 segundos.
 */
export async function freshToken(): Promise<string> {
  const token = Cookies.get('accessToken') ?? '';
  try {
    const { exp } = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (exp * 1000 > Date.now() + 30_000) return token;
  } catch { /* ilegible: se renueva */ }
  return renewSession();
}

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    // En /auth un 401 es "contraseña incorrecta", no una sesión vencida.
    const isAuthForm = /\/auth\/(login|change-password|refresh)/.test(original?.url ?? '');
    if (error.response?.status !== 401 || original._retry || isAuthForm) return Promise.reject(error);
    original._retry = true;
    try {
      if (!Cookies.get('refreshToken')) throw error;
      original.headers.Authorization = `Bearer ${await renewSession()}`;
    } catch {
      clearSession();
      if (!window.location.pathname.startsWith('/login')) window.location.href = '/login?expired=1';
      return Promise.reject(error);
    }
    return api(original);
  },
);

/** Descarga un archivo de la API con la sesión del usuario. */
async function downloadFile(path: string, name: string, params?: Record<string, unknown>) {
  const { data } = await api.get(path, { responseType: 'blob', params });
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

// ─── Auth ────────────────────────────────────────────────────
export const authApi = {
  login: (email: string, password: string) =>
    api.post('/auth/login', { email, password }).then((r) => r.data),
  register: (data: any) => api.post('/auth/register', data).then((r) => r.data),
  me: () => api.get('/auth/me').then((r) => r.data),
  forgotPassword: (email: string) =>
    api.post('/auth/forgot-password', { email }).then((r) => r.data),
  resetPassword: (token: string, password: string) =>
    api.post('/auth/reset-password', { token, password }).then((r) => r.data),
  changePassword: (currentPassword: string, newPassword: string) =>
    api.post('/auth/change-password', { currentPassword, newPassword }).then((r) => r.data),
  logoutAll: () => api.post('/auth/logout-all').then((r) => r.data),
  resendVerification: () => api.post('/auth/resend-verification').then((r) => r.data),
  verifyEmail: (token: string) =>
    api.get(`/auth/verify-email/${token}`).then((r) => r.data),
};

// ─── Careers ─────────────────────────────────────────────────
export const careersApi = {
  list: () => api.get('/careers').then((r) => r.data),
  get: (id: string) => api.get(`/careers/${id}`).then((r) => r.data),
  create: (data: any) => api.post('/careers', data).then((r) => r.data),
  update: (id: string, data: any) => api.patch(`/careers/${id}`, data).then((r) => r.data),
};

// ─── Students ────────────────────────────────────────────────
export const studentsApi = {
  createProfile: (data: any) => api.post('/students/profile', data).then((r) => r.data),
  updateProfile: (data: any) => api.patch('/students/me', data).then((r) => r.data),
  myProfile: () => api.get('/students/me').then((r) => r.data).catch((e) => {
    if (e?.response?.status === 404) return null;
    throw e;
  }),
  list: (params?: any) => {
    const clean: any = {};
    if (params) Object.entries(params).forEach(([k, v]) => { if (v !== '' && v !== null && v !== undefined) clean[k] = v; });
    return api.get('/students', { params: clean }).then((r) => r.data);
  },
  get: (id: string) => api.get(`/students/${id}`).then((r) => r.data),
  validateEligibility: (id: string, isEligible: boolean, notes?: string) =>
    api.patch(`/students/${id}/eligibility`, { isEligible, notes }).then((r) => r.data),
};

// ─── Advisors ────────────────────────────────────────────────
export const advisorsApi = {
  createProfile: (data: any) => api.post('/advisors/profile', data).then((r) => r.data),
  updateProfile: (id: string, data: any) => api.patch(`/advisors/${id}`, data).then((r) => r.data),
  myProfile: () => api.get('/advisors/me').then((r) => r.data),
  myWorks: () => api.get('/thesis-works').then((r) => r.data?.data ?? r.data),
  list: () => api.get('/advisors').then((r) => r.data),
  get: (id: string) => api.get(`/advisors/${id}`).then((r) => r.data),
  update: (id: string, data: any) => api.patch(`/advisors/${id}`, data).then((r) => r.data),
};

// ─── Thesis Works ────────────────────────────────────────────
export const thesisApi = {
  create: (data: any) => api.post('/thesis-works', data).then((r) => r.data),
  list: (params?: any) => {
    const clean: any = {};
    if (params) Object.entries(params).forEach(([k, v]) => { if (v !== '' && v !== null && v !== undefined) clean[k] = v; });
    return api.get('/thesis-works', { params: clean }).then((r) => r.data);
  },
  get: (id: string) => api.get(`/thesis-works/${id}`).then((r) => r.data),
  getById: (id: string) => api.get(`/thesis-works/${id}`).then((r) => r.data),
  update: (id: string, data: any) => api.patch(`/thesis-works/${id}`, data).then((r) => r.data),
  transitions: (id: string) => api.get(`/thesis-works/${id}/transitions`).then((r) => r.data),
  timeline: (id: string) => api.get(`/thesis-works/${id}/timeline`).then((r) => r.data),
  submitDraft: (id: string, notes?: string) => api.post(`/thesis-works/${id}/submit-draft`, { notes }).then((r) => r.data),
  authorizePublication: (id: string, authorized: boolean) =>
    api.patch(`/thesis-works/${id}/publication-authorization`, { authorized }).then((r) => r.data),
  bulkStatus: (ids: string[], status: string, notes?: string) =>
    api.post('/thesis-works/bulk/status', { ids, status, notes }).then((r) => r.data),
  bulkReminder: (ids: string[], message: string) =>
    api.post('/thesis-works/bulk/reminder', { ids, message }).then((r) => r.data),
  updateStatus: (id: string, status: string, notes?: string) =>
    api.patch(`/thesis-works/${id}/status`, { status, notes }).then((r) => r.data),
  submitProposal: (id: string, firma: string) =>
    api.patch(`/thesis-works/${id}/submit-proposal`, { firma }).then((r) => r.data),
  changeAdvisor: (id: string, advisorId: string, reason: string) =>
    api.patch(`/thesis-works/${id}/change-advisor`, { advisorId, reason }).then((r) => r.data),
  advisorHistory: (id: string) => api.get(`/thesis-works/${id}/advisor-history`).then((r) => r.data),
  assignAdvisor: (id: string, advisorId: string) =>
    api.patch(`/thesis-works/${id}/assign-advisor`, { advisorId }).then((r) => r.data),
  metrics: () => api.get('/thesis-works/metrics').then((r) => r.data),
  monthlyStats: () => api.get('/thesis-works/stats/monthly').then((r) => r.data),
  exportCsv: (params?: Record<string, unknown>) => downloadFile('/thesis-works/export', 'trabajos-grado.csv', params),
};

// ─── Agenda e indicadores ────────────────────────────────────
export const agendaApi = {
  list: (from: Date, to: Date) =>
    api.get('/agenda', { params: { from: from.toISOString(), to: to.toISOString() } }).then((r) => r.data),
};

export const insightsApi = {
  process: () => api.get('/insights/process').then((r) => r.data),
};

// ─── Advances ────────────────────────────────────────────────
export const extensionsApi = {
  list: (workId: string) => api.get(`/thesis-works/${workId}/extensions`).then((r) => r.data),
  create: (workId: string, data: { days: number; reason: string; documentId?: string }) =>
    api.post(`/thesis-works/${workId}/extensions`, data).then((r) => r.data),
  pending: () => api.get('/extensions/pending').then((r) => r.data),
  cancel: (id: string) => api.patch(`/extensions/${id}/cancel`).then((r) => r.data),
  endorse: (id: string, note?: string) => api.patch(`/extensions/${id}/endorse`, { note }).then((r) => r.data),
  advisorReject: (id: string, note: string) => api.patch(`/extensions/${id}/advisor-reject`, { note }).then((r) => r.data),
  approve: (id: string, approvedDays?: number, note?: string) =>
    api.patch(`/extensions/${id}/approve`, { approvedDays, note }).then((r) => r.data),
  reject: (id: string, note: string) => api.patch(`/extensions/${id}/reject`, { note }).then((r) => r.data),
};

export const feedbackApi = {
  list: (workId: string) => api.get(`/thesis-works/${workId}/feedback`).then((r) => r.data),
  add: (workId: string, advanceId: string, items: any[]) =>
    api.post(`/thesis-works/${workId}/advances/${advanceId}/feedback`, { items }).then((r) => r.data),
  resolve: (id: string, note?: string) => api.patch(`/feedback/${id}/resolve`, { note }).then((r) => r.data),
  verify: (id: string) => api.patch(`/feedback/${id}/verify`).then((r) => r.data),
  reopen: (id: string, note?: string) => api.patch(`/feedback/${id}/reopen`, { note }).then((r) => r.data),
  remove: (id: string) => api.delete(`/feedback/${id}`).then((r) => r.data),
};

export const milestonesApi = {
  forWork: (workId: string) => api.get(`/thesis-works/${workId}/milestones`).then((r) => r.data),
  complete: (id: string) => api.patch(`/milestones/${id}/complete`).then((r) => r.data),
  reopen: (id: string) => api.patch(`/milestones/${id}/reopen`).then((r) => r.data),
  plan: (careerId: string) => api.get(`/careers/${careerId}/milestone-plan`).then((r) => r.data),
  updatePlan: (careerId: string, data: any) =>
    api.put(`/careers/${careerId}/milestone-plan`, data).then((r) => r.data),
};

export const riskApi = {
  summary: () => api.get('/risk/summary').then((r) => r.data),
};

export const advancesApi = {
  create: (thesisWorkId: string, data: FormData) =>
    api.post(`/thesis-works/${thesisWorkId}/advances`, data, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then((r) => r.data),
  list: (thesisWorkId: string) =>
    api.get(`/thesis-works/${thesisWorkId}/advances`).then((r) => r.data),
  get: (thesisWorkId: string, id: string) =>
    api.get(`/thesis-works/${thesisWorkId}/advances/${id}`).then((r) => r.data),
  download: (thesisWorkId: string, id: string): Promise<{ url: string }> =>
    api.get(`/thesis-works/${thesisWorkId}/advances/${id}/download`).then((r) => r.data),
  review: (thesisWorkId: string, id: string, data: any) =>
    api.patch(`/thesis-works/${thesisWorkId}/advances/${id}/review`, data).then((r) => r.data),
  addComment: (thesisWorkId: string, id: string, content: string, isPrivate = false) =>
    api.post(`/thesis-works/${thesisWorkId}/advances/${id}/comments`, { content, isPrivate }).then((r) => r.data),
};

// ─── Payments ────────────────────────────────────────────────
export const paymentsApi = {
  // Cobros: fija el monto y envía a Caja
  setAmount: (thesisWorkId: string, amount: number, notes?: string) =>
    api.patch(`/thesis-works/${thesisWorkId}/payment/set-amount`, { amount, notes }).then((r) => r.data),
  // Caja: confirma recepción del pago
  cajaConfirm: (thesisWorkId: string, notes?: string) =>
    api.patch(`/thesis-works/${thesisWorkId}/payment/caja-confirm`, { notes }).then((r) => r.data),
  reject: (thesisWorkId: string, reason: string) =>
    api.patch(`/thesis-works/${thesisWorkId}/payment/reject`, { reason }).then((r) => r.data),
  get: (thesisWorkId: string) =>
    api.get(`/thesis-works/${thesisWorkId}/payment`).then((r) => r.data),
  listAll: (status?: string) =>
    api.get('/payments', { params: { status } }).then((r) => r.data),
  exportCsv: () => downloadFile('/payments/export', 'pagos.csv'),
};

// ─── Presentations ───────────────────────────────────────────
export const presentationsApi = {
  schedule: (thesisWorkId: string, data: any) =>
    api.post(`/thesis-works/${thesisWorkId}/presentation/schedule`, data).then((r) => r.data),
  reschedule: (thesisWorkId: string, data: any) =>
    api.patch(`/thesis-works/${thesisWorkId}/presentation/reschedule`, data).then((r) => r.data),
  complete: (thesisWorkId: string) =>
    api.patch(`/thesis-works/${thesisWorkId}/presentation/complete`).then((r) => r.data),
  recordGrade: (thesisWorkId: string, data: any) =>
    api.post(`/thesis-works/${thesisWorkId}/presentation/grades`, data).then((r) => r.data),
  getGrades: (thesisWorkId: string) =>
    api.get(`/thesis-works/${thesisWorkId}/presentation/grades`).then((r) => r.data),
  get: (thesisWorkId: string) =>
    api.get(`/thesis-works/${thesisWorkId}/presentation`).then((r) => r.data),
};

// ─── Documents ───────────────────────────────────────────────
export const documentsApi = {
  upload: (thesisWorkId: string, data: FormData) =>
    api.post(`/thesis-works/${thesisWorkId}/documents`, data, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then((r) => r.data),
  list: (thesisWorkId: string) =>
    api.get(`/thesis-works/${thesisWorkId}/documents`).then((r) => r.data),
  download: (thesisWorkId: string, id: string) =>
    api.get(`/thesis-works/${thesisWorkId}/documents/${id}/download`).then((r) => r.data),
  archive: (thesisWorkId: string, id: string) =>
    api.delete(`/thesis-works/${thesisWorkId}/documents/${id}`).then((r) => r.data),
  review: (thesisWorkId: string, id: string, status: 'APPROVED' | 'CHANGES_REQUESTED', note?: string) =>
    api.patch(`/thesis-works/${thesisWorkId}/documents/${id}/review`, { status, note }).then((r) => r.data),
  pendingReview: () => api.get('/documents/pending-review').then((r) => r.data),
  comments: (thesisWorkId: string, id: string) =>
    api.get(`/thesis-works/${thesisWorkId}/documents/${id}/comments`).then((r) => r.data),
  addComment: (thesisWorkId: string, id: string, content: string) =>
    api.post(`/thesis-works/${thesisWorkId}/documents/${id}/comments`, { content }).then((r) => r.data),
  setVisibility: (thesisWorkId: string, id: string, isPublic: boolean) =>
    api.patch(`/thesis-works/${thesisWorkId}/documents/${id}/visibility`, { isPublic }).then((r) => r.data),
};

// ─── Repository ──────────────────────────────────────────────
export const repositoryApi = {
  list: (params?: any) => api.get('/repository', { params }).then((r) => r.data),
  get: (id: string) => api.get(`/repository/${id}`).then((r) => r.data),
  download: (id: string) => api.get(`/repository/${id}/download`).then((r) => r.data),
  stats: () => api.get('/repository/stats').then((r) => r.data),
};

// ─── Notifications ───────────────────────────────────────────
export const notificationsApi = {
  getAll: (page = 1, type?: string) =>
    api.get('/notifications', { params: { page, limit: 20, type: type || undefined } }).then((r) => r.data),
  getUnread: () => api.get('/notifications/unread').then((r) => r.data),
  markRead: (id: string) => api.patch(`/notifications/${id}/read`).then((r) => r.data),
  markAllRead: () => api.patch('/notifications/read-all').then((r) => r.data),
};

// ─── Users ───────────────────────────────────────────────────
export const usersApi = {
  list: (params?: any) => {
    const clean: any = {};
    if (params) Object.entries(params).forEach(([k, v]) => { if (v !== '' && v !== null && v !== undefined) clean[k] = v; });
    return api.get('/users', { params: clean }).then((r) => r.data);
  },
  get: (id: string) => api.get(`/users/${id}`).then((r) => r.data),
  updateMe: (data: any) => api.patch('/users/me', data).then((r) => r.data),
  adminUpdate: (id: string, data: any) => api.patch(`/users/${id}`, data).then((r) => r.data),
  adminCreate: (data: any) => api.post('/users', data).then((r) => r.data),
};

// ─── Thesis Documents ────────────────────────────────────────
export const thesisDocumentsApi = {
  getOrCreate: (thesisWorkId: string, docType = 'THESIS') =>
    api.get(`/thesis-works/${thesisWorkId}/document`, { params: { docType } }).then((r) => r.data),
  listByWork: (thesisWorkId: string) =>
    api.get(`/thesis-works/${thesisWorkId}/document/list`).then((r) => r.data),
  getStats: (thesisWorkId: string, docType = 'THESIS') =>
    api.get(`/thesis-works/${thesisWorkId}/document/stats`, { params: { docType } }).then((r) => r.data),
};

// ─── Exports ─────────────────────────────────────────────────
export const exportsApi = {
  downloadDocx: async (thesisWorkId: string) => {
    const res = await api.get(`/thesis-works/${thesisWorkId}/document/export/docx`, {
      responseType: 'blob',
    });
    const url = URL.createObjectURL(new Blob([res.data]));
    const a = document.createElement('a');
    a.href = url;
    a.download = res.headers['content-disposition']?.match(/filename="(.+)"/)?.[1] ?? 'tesis.docx';
    a.click();
    URL.revokeObjectURL(url);
  },
};

// ─── Document Nodes ──────────────────────────────────────────
export const documentNodesApi = {
  // Tree from a document
  tree: (documentId: string) =>
    api.get(`/thesis-documents/${documentId}/nodes`).then((r) => r.data),
  create: (documentId: string, data: any) =>
    api.post(`/thesis-documents/${documentId}/nodes`, data).then((r) => r.data),
  reorder: (documentId: string, items: { id: string; order: number }[]) =>
    api.patch(`/thesis-documents/${documentId}/nodes/reorder`, { items }).then((r) => r.data),
  // Single node
  get: (id: string) => api.get(`/document-nodes/${id}`).then((r) => r.data),
  update: (id: string, data: any) => api.patch(`/document-nodes/${id}`, data).then((r) => r.data),
  move: (id: string, data: { parentId?: string | null; order: number }) =>
    api.patch(`/document-nodes/${id}/move`, data).then((r) => r.data),
  remove: (id: string) => api.delete(`/document-nodes/${id}`).then((r) => r.data),
  // State transitions
  start: (id: string) => api.patch(`/document-nodes/${id}/start`, {}).then((r) => r.data),
  submit: (id: string, notes?: string) =>
    api.patch(`/document-nodes/${id}/submit`, { notes }).then((r) => r.data),
  approve: (id: string, notes?: string) =>
    api.patch(`/document-nodes/${id}/approve`, { notes }).then((r) => r.data),
  returnNode: (id: string, notes?: string) =>
    api.patch(`/document-nodes/${id}/return`, { notes }).then((r) => r.data),
  // Comments
  addComment: (id: string, data: { content: string; blockId?: string; parentId?: string }) =>
    api.post(`/document-nodes/${id}/comments`, data).then((r) => r.data),
  resolveComment: (commentId: string) =>
    api.patch(`/document-nodes/comments/${commentId}/resolve`, {}).then((r) => r.data),
  // Versions
  listVersions: (id: string) => api.get(`/document-nodes/${id}/versions`).then((r) => r.data),
  saveVersion: (id: string, data?: { label?: string }) =>
    api.post(`/document-nodes/${id}/versions`, data ?? {}).then((r) => r.data),
};

// ─── Blocks ──────────────────────────────────────────────────
export const blocksApi = {
  list: (nodeId: string) =>
    api.get(`/document-nodes/${nodeId}/blocks`).then((r) => r.data),
  create: (nodeId: string, data: any) =>
    api.post(`/document-nodes/${nodeId}/blocks`, data).then((r) => r.data),
  reorder: (nodeId: string, items: { id: string; order: number }[]) =>
    api.patch(`/document-nodes/${nodeId}/blocks/reorder`, { items }).then((r) => r.data),
  get: (id: string) => api.get(`/blocks/${id}`).then((r) => r.data),
  update: (id: string, data: any) => api.patch(`/blocks/${id}`, data).then((r) => r.data),
  delete: (id: string) => api.delete(`/blocks/${id}`).then((r) => r.data),
  listVersions: (id: string) => api.get(`/blocks/${id}/versions`).then((r) => r.data),
  saveVersion: (id: string, message?: string) =>
    api.post(`/blocks/${id}/versions`, { message }).then((r) => r.data),
  restore: (id: string, versionNum: number) =>
    api.patch(`/blocks/${id}/restore/${versionNum}`, {}).then((r) => r.data),
};

// ─── Meetings ────────────────────────────────────────────────
export const meetingsApi = {
  list: (thesisWorkId: string) =>
    api.get(`/thesis-works/${thesisWorkId}/meetings`).then((r) => r.data),
  create: (thesisWorkId: string, data: any) =>
    api.post(`/thesis-works/${thesisWorkId}/meetings`, data).then((r) => r.data),
  respond: (id: string, data: { accept: boolean; scheduledAt?: string; location?: string; virtualLink?: string; reply?: string }) =>
    api.patch(`/meetings/${id}/respond`, data).then((r) => r.data),
  complete: (id: string, notes?: string) =>
    api.patch(`/meetings/${id}/complete`, { notes }).then((r) => r.data),
  cancel: (id: string, reason?: string) =>
    api.delete(`/meetings/${id}`, { data: { reason } }).then((r) => r.data),
};

// ─── Audit ───────────────────────────────────────────────────
export const auditApi = {
  list: (params?: any) => api.get('/audit', { params }).then((r) => r.data),
};

// ─── Messages (Chat) ─────────────────────────────────────────
export const messagesApi = {
  list: (thesisWorkId: string) =>
    api.get(`/thesis-works/${thesisWorkId}/messages`).then((r) => r.data),
  send: (thesisWorkId: string, content: string) =>
    api.post(`/thesis-works/${thesisWorkId}/messages`, { content }).then((r) => r.data),
  markRead: (thesisWorkId: string) =>
    api.patch(`/thesis-works/${thesisWorkId}/messages/read`).then((r) => r.data),
  unreadCount: (thesisWorkId: string) =>
    api.get(`/thesis-works/${thesisWorkId}/messages/unread`).then((r) => r.data),
};

// ─── Templates ───────────────────────────────────────────────
export const templatesApi = {
  list: (careerId?: string, docType?: string) =>
    api.get('/templates', { params: { careerId: careerId || undefined, docType: docType || undefined } }).then((r) => r.data),
  get: (id: string) => api.get(`/templates/${id}`).then((r) => r.data),
  create: (data: any) => api.post('/templates', data).then((r) => r.data),
  update: (id: string, data: any) => api.patch(`/templates/${id}`, data).then((r) => r.data),
  remove: (id: string) => api.delete(`/templates/${id}`).then((r) => r.data),
  setDefault: (id: string, careerId: string) =>
    api.patch(`/templates/${id}/set-default`, { careerId }).then((r) => r.data),
  addNode: (templateId: string, data: any) =>
    api.post(`/templates/${templateId}/nodes`, data).then((r) => r.data),
  reorderNodes: (templateId: string, items: { id: string; order: number }[]) =>
    api.patch(`/templates/${templateId}/nodes/reorder`, { items }).then((r) => r.data),
  updateNode: (nodeId: string, data: any) =>
    api.patch(`/templates/nodes/${nodeId}`, data).then((r) => r.data),
  removeNode: (nodeId: string) =>
    api.delete(`/templates/nodes/${nodeId}`).then((r) => r.data),
};
