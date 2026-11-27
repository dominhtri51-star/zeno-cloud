import axios from 'axios';
import { Capacitor } from '@capacitor/core';

export const getBaseURL = () => {
  if (typeof window !== 'undefined') {
    if (
      // App điện thoại (Capacitor chạy ở https://localhost) và file tĩnh -> gọi Cloud Run.
      // Trình duyệt mở http://localhost:4000 (server Zeno chạy trên máy) hoặc :5173 (vite, có proxy)
      // -> gọi /api của CHÍNH server đó, để thử được bản sửa trên máy trước khi deploy.
      Capacitor.isNativePlatform() || 
      window.location.protocol === 'capacitor:' || 
      window.location.protocol === 'file:'
    ) {
      return 'https://zeno-solar-718053420093.asia-southeast1.run.app/api';
    }
  }
  return '/api';
};

const defaultAdapter = axios.getAdapter(axios.defaults.adapter);

export const isDemoToken = (token) => Boolean(token && String(token).startsWith('demo_token_'));

export const isSafeReadOnlyGuard = () => {
  if (typeof window === 'undefined') return false;
  const token = localStorage.getItem('zeno_token') || '';
  return isDemoToken(token) || localStorage.getItem('zeno_safe_readonly') === 'true';
};

const api = axios.create({
  baseURL: getBaseURL(),
  timeout: 60000,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Interceptor đính kèm Token + Sandbox Demo An Toàn & Khóa Bảo Vệ Biến Tần Thật
api.interceptors.request.use(async (config) => {
  const token = typeof window !== 'undefined' ? localStorage.getItem('zeno_token') : null;
  if (token) {
    config.headers['Authorization'] = `Bearer ${token}`;
  }

  // 1. Nếu đang ở phiên Demo Sandbox => Xử lý cục bộ 100%, tuyệt đối không gọi ra ngoài
  if (isDemoToken(token)) {
    config.adapter = async (cfg) => {
      const { handleDemoRequest } = await import('../core/demo/demoSandbox.js');
      const data = await handleDemoRequest(cfg);
      return {
        data,
        status: 200,
        statusText: 'OK',
        headers: {},
        config: cfg
      };
    };
    return config;
  }

  // 2. Khóa an toàn Read-Only khi bật cờ bảo vệ phần cứng trên môi trường phát triển
  const method = String(config.method || 'get').toLowerCase();
  const url = String(config.url || '');
  const isDangerousWrite =
    method !== 'get' &&
    (/\/config\/|\/write|\/delete|\/reassign|\/share|\/unshare|\/reset-password/i.test(url) ||
      (url.includes('/stations/settings') && method === 'post'));

  if (isDangerousWrite && typeof window !== 'undefined' && localStorage.getItem('zeno_safe_readonly') === 'true') {
    return Promise.reject(
      new Error('🛡️ Đang bật Khóa An Toàn Giao Diện: Đã chặn gửi lệnh thay đổi cấu hình tới trạm biến tần thật.')
    );
  }

  return config;
}, (error) => Promise.reject(error));

// Coalesce nhiều request bị 401 cùng lúc vào 1 lần gọi /auth/refresh duy nhất (chống stampede)
let refreshInFlight = null;

// Interceptor xử lý lỗi & tự động làm mới Token 2 tiếng (Auto-Refresh Token)
api.interceptors.response.use(
  (response) => response.data,
  async (error) => {
    const originalRequest = error.config;
    if (error.response?.status === 401 && originalRequest && !originalRequest._retry && !String(originalRequest.url || '').includes('/auth/login') && !String(originalRequest.url || '').includes('/auth/refresh')) {
      originalRequest._retry = true;
      try {
        if (!refreshInFlight) {
          const oldToken = localStorage.getItem('zeno_token');
          refreshInFlight = axios.post(`${getBaseURL()}/auth/refresh`, { token: oldToken })
            .then((refreshRes) => {
              if (refreshRes.data && refreshRes.data.success && refreshRes.data.token) {
                const newToken = refreshRes.data.token;
                localStorage.setItem('zeno_token', newToken);
                return newToken;
              }
              return null;
            })
            .finally(() => {
              refreshInFlight = null;
            });
        }
        const newToken = await refreshInFlight;
        if (newToken) {
          originalRequest.headers['Authorization'] = `Bearer ${newToken}`;
          return api(originalRequest);
        }
      } catch (refreshErr) {
        console.warn('[API Auto-Refresh Error]:', refreshErr.message);
        // Phiên Zeno không còn hợp lệ (đổi phân quyền, bị đại lý khóa / đổi mật khẩu...) => về màn hình đăng nhập
        if (refreshErr.response?.status === 401 && !sessionStorage.getItem('zeno_session_reset')) {
          try {
            sessionStorage.setItem('zeno_session_reset', '1');
            localStorage.removeItem('zeno_token');
            localStorage.removeItem('zeno_user');
            setTimeout(() => { sessionStorage.removeItem('zeno_session_reset'); window.location.reload(); }, 300);
          } catch (e) {}
        }
      }
    }
    const message = error.response?.data?.message || 
                    error.response?.data?.msg || 
                    error.response?.data?.localMessage || 
                    error.response?.data?.error || 
                    (typeof error.response?.data === 'string' ? error.response.data : null) ||
                    error.message || 
                    'Lỗi kết nối máy chủ';
    return Promise.reject(new Error(message));
  }
);

export const authService = {
  login: (data) => api.post('/auth/login', data),
  register: (data) => api.post('/auth/register', data),
  logout: () => api.post('/auth/logout'),
  refreshToken: (account) => api.post('/auth/refresh', { 
    token: localStorage.getItem('zeno_token'),
    account 
  }),
  getHealth: () => api.get('/health'),
  getApiHealth: () => api.get('/health'),
  changePassword: (data) => api.post('/auth/change-password', data),
  sendRecoveryOtp: (data) => api.post('/auth/send-recovery-otp', data),
  verifyRecoveryOtp: (data) => api.post('/auth/verify-recovery-otp', data),
  getSettings: (account) => api.get(`/auth/settings?account=${account || 'default'}`),
  updateSettings: (data) => api.post('/auth/settings', data),
  getTechnicianCodes: () => api.get('/auth/technician-codes'),
  createTechnicianCode: (data) => api.post('/auth/technician-codes', data),
  deleteTechnicianCode: (code) => api.delete(`/auth/technician-codes/${code}`),
  sendCloudOtp: (data) => api.post('/auth/send-cloud-otp', data),
  registerSunwise: (data) => api.post('/auth/register-sunwise', data),
  updatePhone: (data) => api.post('/auth/update-phone', data),
  deleteMyAccount: (data) => api.post('/auth/delete-account', data),
  requestPublicDeleteAccount: (data) => api.post('/public/request-delete-account', data)
};

export const customerService = {
  getCustomers: () => api.get('/customers'),
  getCustomer: (id) => api.get(`/customers/${id}`),
  createCustomer: (data) => api.post('/customers', data),
  updateCustomer: (id, data) => api.put(`/customers/${id}`, data),
  setTechnicianCode: (id, data) => api.post(`/customers/${id}/technician-code`, data),
  resetPassword: (id, newPassword, targetPassword = 'zeno', account) => api.post(`/customers/${id}/reset-password`, { newPassword, targetPassword, account }),
  syncCloudCustomer: (id, data) => api.post(`/customers/${id}/sync-cloud`, data),
  deleteCustomer: (id, adminPassword, account) => api.delete(`/customers/${id}`, { data: { adminPassword, account } })
};

export const groupService = {
  getGroups: () => api.get('/groups'),
  createGroup: (data) => api.post('/groups', data),
  getGroupMembers: (groupId) => api.get(`/groups/${groupId}/members`),
  addMember: (groupId, userId) => api.post(`/groups/${groupId}/members`, { userId })
};

export const publicService = {
  sendOtp: (data) => api.post('/public/send-otp', data),
  register: (data) => api.post('/public/register', data),
  getAreaCodes: () => api.get('/public/area-codes')
};

export const monitoringService = {
  getStations: () => api.get('/stations'),
  getStation: (id) => api.get(`/stations/${id}`),
  deleteStation: (id, adminPassword) => api.delete(`/stations/${id}`, { data: { adminPassword } }),
  getStationSettings: (stationId) => api.get(`/stations/settings?stationId=${stationId || 'ST-001'}`),
  updateStationSettings: (stationId, settings) => api.post('/stations/settings', { stationId, settings }),
  getAlarms: () => api.get('/alarms'),
  resolveAlarm: (id) => api.put(`/alarms/${id}/resolve`),
  shareStation: (stationIdOrData, payload = {}) => {
    if (typeof stationIdOrData === 'object' && stationIdOrData !== null) {
      return api.post('/stations/share', stationIdOrData);
    }
    return api.post('/stations/share', { stationId: stationIdOrData, ...payload });
  },
  unshareStation: (stationIdOrData, dealerAccount) => {
    if (typeof stationIdOrData === 'object' && stationIdOrData !== null) {
      return api.post('/stations/unshare', stationIdOrData);
    }
    return api.post('/stations/unshare', { stationId: stationIdOrData, dealerAccount });
  },
  revokeStationShare: (stationIdOrData, dealerAccount) => {
    if (typeof stationIdOrData === 'object' && stationIdOrData !== null) {
      return api.post('/stations/unshare', stationIdOrData);
    }
    return api.post('/stations/unshare', { stationId: stationIdOrData, dealerAccount });
  },
  getStationShares: (stationId) => api.get(`/stations/shares?stationId=${stationId}`),
  getAvailableDealers: () => api.get('/stations/dealers-list'),
  getDealersList: () => api.get('/stations/dealers-list'),
  reassignDealer: (data) => api.post('/stations/reassign-dealer', data),
  deleteDeviceSafe: (data) => api.post('/stations/delete-device', data),
  startFastReport: (deviceId, stationId = null) => api.post('/stations/fast-report/start', { deviceId, stationId })
};

export default api;
