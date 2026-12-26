import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "/api/v1",
  withCredentials: true,
});

// Request Interceptor: Attach JWT Access Token
api.interceptors.request.use((config) => {
 const token = localStorage.getItem("touros_token");
 if (token) {
 config.headers = config.headers || {};
 config.headers.Authorization = `Bearer ${token}`;
 }
 return config;
});

// Response Interceptor: Handle Token Expiration & Refresh
api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const originalRequest = err.config;
    if (err.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;
      if (originalRequest.url?.includes("/auth/login") || originalRequest.url?.includes("/auth/refresh-token")) {
        return Promise.reject(err);
      }
      try {
        const { data } = await axios.post(
          `${api.defaults.baseURL}/auth/refresh-token`,
          {},
          { withCredentials: true }
        );
        if (data.token) {
          localStorage.setItem("touros_token", data.token);
          api.defaults.headers.common["Authorization"] = `Bearer ${data.token}`;
          originalRequest.headers["Authorization"] = `Bearer ${data.token}`;
          return api(originalRequest);
        }
      } catch (refreshErr) {
        localStorage.removeItem("touros_token");
      }
    }
    return Promise.reject(err);
  }
);

// 1. AUTH API 
export const authApi = {
 login: (credentials: { email: string; password: string }) =>api.post("/auth/login", credentials),
 logout: () =>api.post("/auth/logout"),
 refreshToken: () =>api.post("/auth/refresh-token"),
 getMe: () =>api.get("/auth/me"),
 updateProfile: (data: { phone?: string; email?: string; full_name?: string }) =>api.put("/auth/me", data),
};

// 2. DASHBOARD API 
export const dashboardApi = {
  getFounderOverview: (params?: object) => api.get("/dashboard/founder", { params }),
  getLeaderSaleOverview: (params?: object) => api.get("/dashboard/leader-sale", { params }),
  getLeaderHDVOverview: (params?: object) => api.get("/dashboard/leader-hdv", { params }),
  getSaleOverview: (params?: object) => api.get("/dashboard/sale", { params }),
  getHDVOverview: (params?: object) => api.get("/dashboard/hdv", { params }),
  getLeaderboard: () => api.get("/dashboard/leaderboard"),
  getCalendarTours: (month: number, year: number) => api.get("/dashboard/calendar-tours", { params: { month, year } }),
  getAnalytics: (params?: object) => api.get("/dashboard/analytics", { params }),
};

// 3. TOURS API 
export const toursApi = {
  list: (params?: object) => api.get("/tours", { params }),
  get: (id: number | string) => api.get(`/tours/${id}`),
  create: (data: object) => api.post("/tours", data),
  update: (id: number | string, data: object) => api.put(`/tours/${id}`, data),
  delete: (id: number | string) => api.delete(`/tours/${id}`),
  createSchedule: (tourId: number | string, data: object) => api.post(`/tours/${tourId}/schedules`, data),
  updateSchedule: (scheduleId: number | string, data: object) => api.put(`/tours/schedules/${scheduleId}`, data),
  updateScheduleCosts: (scheduleId: number | string, data: object) => api.put(`/tours/schedules/${scheduleId}/costs`, data),
  deleteSchedule: (scheduleId: number | string) => api.delete(`/tours/schedules/${scheduleId}`),
  cancelTour: (id: number | string, reason: string) => api.post(`/tours/${id}/cancel`, { reason }),
};

// 4. TOUR STAFF & COSTS API 
export const tourStaffApi = {
 list: (tourId: number | string) =>api.get(`/tours/${tourId}/staff`),
 create: (tourId: number | string, data: object) =>api.post(`/tours/${tourId}/staff`, data),
 update: (tourId: number | string, id: number, data: object) =>api.put(`/tours/${tourId}/staff/${id}`, data),
 remove: (tourId: number | string, id: number) =>api.delete(`/tours/${tourId}/staff/${id}`),
};

export const tourCostsApi = {
 list: (tourId: number | string) =>api.get(`/tours/${tourId}/costs`),
};

// 5. CUSTOMERS & PII API 
export const customersApi = {
 list: (params?: object) =>api.get("/customers", { params }),
 get: (id: number | string) =>api.get(`/customers/${id}`),
 create: (data: object) =>api.post("/customers", data),
 update: (id: number | string, data: object) =>api.put(`/customers/${id}`, data),
 delete: (id: number | string) =>api.delete(`/customers/${id}`),
 revealPII: (id: number | string) =>api.get(`/customers/${id}/reveal-pii`),
};

// 6. COSTS API 
export const costsApi = {
  list: (params?: object) => api.get("/costs", { params }),
  create: (data: object) => api.post("/costs", data),
  approve: (id: number | string) => api.put(`/costs/${id}/approve`),
  reject: (id: number | string) => api.put(`/costs/${id}/reject`),
  delete: (id: number | string) => api.delete(`/costs/${id}`),
};

// 7. PAYROLL API 
export const payrollApi = {
 list: (period?: string) =>api.get("/payroll", { params: { period } }),
 listPeriods: () =>api.get("/payroll/periods"),
 createPeriod: (data: object) =>api.post("/payroll/periods", data),
 getPeriodSummary: (periodId: number | string) =>api.get(`/payroll/periods/${periodId}`),
 lockPeriod: (periodId: number | string) =>api.post(`/payroll/periods/${periodId}/lock`),
 mySalaries: (period?: string) => api.get("/payroll/me", { params: { period } }),
 getReceivableOrders: (userId: number | string, period?: string) => api.get(`/payroll/receivables/${userId}`, { params: { period } }),
 createSalary: (data: object) =>api.post("/payroll/salaries", data),
 updateSalary: (id: number, data: object) =>api.put(`/payroll/salaries/${id}`, data),
 approveRecord: (id: number | string, period?: string) => api.put(`/payroll/records/${id}/approve`, { period }),
 approveAll: (period: string) =>api.put("/payroll/approve-all", { period }),
 updateSalaryOverride: (userId: number, data: object) =>api.put(`/payroll/overrides/${userId}`, data),
};

// 8. EMPLOYEES API 
export const employeesApi = {
  list: (params?: object) => api.get("/employees", { params }),
  get: (id: number | string) => api.get(`/employees/${id}`),
  create: (data: object) => api.post("/employees", data),
  update: (id: number | string, data: object) => api.put(`/employees/${id}`, data),
  promote: (id: number | string, newLevel: string, newRole?: string) => api.put(`/employees/${id}/level`, { newLevel, newRole }),
  updateSalary: (id: number | string, data: { level?: string; role?: string; salary?: number; commission_rate?: string }) => api.put(`/employees/${id}/salary`, data),
  updateStatus: (id: number | string, status: string) => api.put(`/employees/${id}/status`, { status }),
  delete: (id: number | string) => api.delete(`/employees/${id}`),
  revealPII: (id: number | string) => api.get(`/employees/${id}/reveal-pii`),
};

// 9. TEAMS API 
export const teamsApi = {
  list: (params?: object) => api.get("/teams", { params }),
  getStats: (params?: object) => api.get("/teams/stats", { params }),
  getRequests: () => api.get("/teams/requests"),
  getMembers: (teamId: number | string, params?: object) => api.get(`/teams/${teamId}/members`, { params }),
  create: (data: object) => api.post("/teams", data),
  update: (id: number | string, data: object) => api.put(`/teams/${id}`, data),
  delete: (id: number | string) => api.delete(`/teams/${id}`),
  addMember: (teamId: number | string, userId: number | string) => api.post(`/teams/${teamId}/members`, { user_id: userId }),
  removeMember: (teamId: number | string, userId: number | string) => api.delete(`/teams/${teamId}/members/${userId}`),
  approveRequest: (requestId: number | string) => api.put(`/teams/requests/${requestId}/approve`),
  rejectRequest: (requestId: number | string) => api.put(`/teams/requests/${requestId}/reject`),
};

// 10. BOOKINGS API 
export const bookingsApi = {
  create: (data: object) => api.post("/bookings", data),
  update: (id: number | string, data: object) => api.put(`/bookings/${id}`, data),
  forfeit: (id: number | string, reason?: string) => api.put(`/bookings/${id}/forfeit`, { reason }),
  restore: (id: number | string) => api.put(`/bookings/${id}/restore`),
  delete: (id: number | string) => api.delete(`/bookings/${id}`),
  getBills: (id: number | string) => api.get(`/bookings/${id}/bills`),
  removeBill: (bookingId: number | string, billId: number | string) =>
    api.delete(`/bookings/${bookingId}/bills/${billId}`),
};

// 11. UPLOAD API 
export const uploadApi = {
  uploadBill: async (file: File): Promise<{ success: boolean; file: { url: string; relativePath: string; filename: string; originalName: string; size: number } }> => {
    const formData = new FormData();
    formData.append('bill', file);
    const res = await api.post('/upload/bill', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    return res.data;
  },
  uploadBillWithProgress: async (
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<{
    success: boolean;
    file: {
      url: string;
      relativePath: string;
      filename: string;
      originalName: string;
      size: number;
      mimetype?: string;
    };
  }> => {
    const formData = new FormData();
    formData.append('bill', file);
    const res = await api.post('/upload/bill', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      onUploadProgress: (progressEvent) => {
        if (progressEvent.total && onProgress) {
          const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onProgress(percent);
        }
      },
    });
    return res.data;
  },
};

export default api;
