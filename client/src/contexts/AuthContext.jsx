import React, { createContext, useContext, useState, useEffect } from 'react';
import axios from 'axios';
import { authService, getBaseURL } from '../services/api';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('zeno_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [token, setToken] = useState(() => localStorage.getItem('zeno_token') || null);
  const [mode, setMode] = useState(() => localStorage.getItem('zeno_mode') || 'DEMO');
  const [loading, setLoading] = useState(false);

  // Kiểm tra lại phiên đã lưu mỗi lần mở app: vai trò (đại lý / người dùng cuối) lấy từ SERVER,
  // không tin bản lưu trong máy. Phiên kiểu cũ (trước khi đổi phân quyền) bị server từ chối => về màn hình đăng nhập.
  useEffect(() => {
    const saved = localStorage.getItem('zeno_token');
    if (!saved || saved.startsWith('demo_token')) return;
    let cancelled = false;
    const clearSession = () => {
      localStorage.removeItem('zeno_user');
      localStorage.removeItem('zeno_token');
      localStorage.removeItem('zeno_refresh_token');
      setUser(null);
      setToken(null);
    };
    // Token kiểu cũ không có chữ ký (".") — chắc chắn không còn hợp lệ
    if (!saved.includes('.')) { clearSession(); return; }
    axios.post(`${getBaseURL()}/auth/refresh`, { token: saved }, { headers: { Authorization: `Bearer ${saved}` }, timeout: 30000 })
      .then(({ data }) => {
        if (cancelled || !data?.success || !data.token) return;
        localStorage.setItem('zeno_token', data.token);
        setToken(data.token);
        if (data.user) {
          setUser(prev => {
            const next = { ...(prev || {}), ...data.user };
            localStorage.setItem('zeno_user', JSON.stringify(next));
            return next;
          });
        }
      })
      .catch((err) => {
        if (!cancelled && err.response?.status === 401) clearSession();
        // lỗi mạng: giữ phiên, thử lại lần mở app sau
      });
    return () => { cancelled = true; };
  }, []);

  const login = async (credentials) => {
    setLoading(true);
    try {
      const normalizedAcc = String(credentials?.account || '').trim().toLowerCase();
      const rawPass = String(credentials?.password || '').trim();

      // Hỗ trợ tài khoản kiểm định chuyên biệt dành cho Apple App Store Review (cô lập phần cứng 100%)
      if (
        normalizedAcc === 'apple.review@zenosolar.vn' ||
        normalizedAcc === 'applereview' ||
        normalizedAcc === 'demo.applereview'
      ) {
        const { APPLE_REVIEW_CREDENTIALS, DEMO_ACCOUNTS } = await import('../core/demo/demoSandbox.js');
        if (rawPass !== APPLE_REVIEW_CREDENTIALS.password) {
          return { success: false, message: 'Tài khoản hoặc mật khẩu không chính xác.' };
        }
        const { token: reviewToken, ...reviewUser } = DEMO_ACCOUNTS.reviewer;
        setUser(reviewUser);
        setToken(reviewToken);
        setMode('REVIEW_DEMO');
        localStorage.setItem('zeno_user', JSON.stringify(reviewUser));
        localStorage.setItem('zeno_token', reviewToken);
        localStorage.setItem('zeno_mode', 'REVIEW_DEMO');
        localStorage.removeItem('zeno_manual_logout');
        return { success: true, user: reviewUser, mode: 'REVIEW_DEMO' };
      }

      const res = await authService.login(credentials);
      if (res.success) {
        setUser(res.user);
        setToken(res.token);
        setMode(res.mode || 'LIVE');
        localStorage.setItem('zeno_user', JSON.stringify(res.user));
        localStorage.setItem('zeno_token', res.token);
        localStorage.setItem('zeno_mode', res.mode || 'LIVE');
        localStorage.removeItem('zeno_manual_logout');
        if (res.refreshToken) {
          localStorage.setItem('zeno_refresh_token', res.refreshToken);
        }
        if (credentials?.account && credentials?.password && localStorage.getItem('zeno_remember_password') !== 'false') {
          try {
            localStorage.setItem('zeno_saved_account', String(credentials.account).trim());
            localStorage.setItem('zeno_saved_password', btoa(encodeURIComponent(String(credentials.password).trim())));
            localStorage.setItem('zeno_remember_password', 'true');
          } catch (e) {}
        }
        return { success: true, user: res.user };
      }
      return { success: false, message: res.message };
    } catch (err) {
      return { success: false, message: err.message };
    } finally {
      setLoading(false);
    }
  };

  const register = async (userData) => {
    setLoading(true);
    try {
      const res = await authService.register(userData);
      if (res.success) {
        setUser(res.user);
        setToken(res.token);
        setMode(res.mode || 'LIVE');
        localStorage.setItem('zeno_user', JSON.stringify(res.user));
        localStorage.setItem('zeno_token', res.token);
        localStorage.setItem('zeno_mode', res.mode || 'LIVE');
        localStorage.removeItem('zeno_manual_logout');
        return { success: true, user: res.user, message: res.message };
      }
      return { success: false, message: res.message };
    } catch (err) {
      return { success: false, message: err.message };
    } finally {
      setLoading(false);
    }
  };

  const loginDemo = async (roleKey = 'enduser') => {
    setLoading(true);
    try {
      const { DEMO_ACCOUNTS } = await import('../core/demo/demoSandbox.js');
      const chosen = DEMO_ACCOUNTS[roleKey] || DEMO_ACCOUNTS.enduser;
      const { token: demoToken, ...demoUser } = chosen;
      setUser(demoUser);
      setToken(demoToken);
      setMode('DEMO');
      localStorage.setItem('zeno_user', JSON.stringify(demoUser));
      localStorage.setItem('zeno_token', demoToken);
      localStorage.setItem('zeno_mode', 'DEMO');
      localStorage.removeItem('zeno_manual_logout');
      return { success: true, user: demoUser, mode: 'DEMO' };
    } finally {
      setLoading(false);
    }
  };

  const updateUser = (updatedFields) => {
    setUser(prev => {
      const next = { ...prev, ...updatedFields };
      localStorage.setItem('zeno_user', JSON.stringify(next));
      return next;
    });
  };

  const logout = async () => {
    try {
      await authService.logout();
    } catch (e) {
      // ignore
    }
    if (user?.account && !localStorage.getItem('zeno_saved_account')) {
      try {
        localStorage.setItem('zeno_saved_account', user.account);
      } catch (e) {}
    }
    setUser(null);
    setToken(null);
    localStorage.removeItem('zeno_user');
    localStorage.removeItem('zeno_token');
    localStorage.removeItem('zeno_mode');
    localStorage.removeItem('zeno_refresh_token');
    localStorage.setItem('zeno_manual_logout', 'true');
  };

  return (
    <AuthContext.Provider value={{ user, token, mode, loading, login, register, loginDemo, logout, updateUser, isAuthenticated: !!token }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
