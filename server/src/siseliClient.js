const axios = require('axios');
const config = require('./config');
require('./utils/siseliSign');

class SiseliClient {
  getBaseUrl() {
    try {
      const liveCloud = require('./services/liveCloud');
      return liveCloud.baseUrl || config.siseli.baseUrl;
    } catch (e) {
      return config.siseli.baseUrl;
    }
  }

  async resolveCloudToken(token = null) {
    if (!token || token.startsWith('demo_token')) return null;
    if (!token.startsWith('zeno_token_')) return token;
    try {
      const liveCloud = require('./services/liveCloud');
      const cached = liveCloud.getUserCloudToken(token);
      if (cached) return cached;
      const acc = String(liveCloud.getAccountFromToken(token) || '').toLowerCase().trim();
      if (!acc) return null;
      if (acc === 'sungo.vn') return await liveCloud.getValidToken();
      return await liveCloud.getValidUserToken(acc, false);
    } catch (e) {
      return null;
    }
  }

  getHeaders(token = null) {
    const headers = {
      'Content-Type': 'application/json',
      'IOT-Time-Zone': 'Asia/Ho_Chi_Minh',
      'Time-Zone': 'Asia/Ho_Chi_Minh',
      'Accept-Language': 'vi',
      'X-Helios-Provider': 'sunwise',
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    };
    let effective = token;
    if (effective && effective.startsWith('zeno_token_')) {
      try {
        const liveCloud = require('./services/liveCloud');
        effective = liveCloud.getUserCloudToken(effective) || null;
      } catch (e) {
        effective = null;
      }
    }
    if (effective && !effective.startsWith('demo_token')) {
      headers['IOT-Token'] = effective;
      headers['Access-Token'] = effective;
      headers['Authorization'] = `Bearer ${effective}`;
    }
    return headers;
  }

  // Gửi request POST kèm Token
  async post(endpoint, data = {}, token = null) {
    try {
      const url = `${this.getBaseUrl()}${endpoint}`;
      const cloudTok = await this.resolveCloudToken(token);
      const headers = this.getHeaders(cloudTok);
      const response = await axios.post(url, data, { headers, timeout: config.siseli.timeout });
      return {
        success: true,
        status: response.status,
        data: response.data
      };
    } catch (error) {
      console.warn(`[Siseli API POST ${endpoint} Error]:`, error.response?.data || error.message);
      return {
        success: false,
        status: error.response?.status || 500,
        data: error.response?.data || { code: -1, message: error.message }
      };
    }
  }

  // Gửi request GET kèm Token
  async get(endpoint, token = null) {
    try {
      const url = `${this.getBaseUrl()}${endpoint}`;
      const cloudTok = await this.resolveCloudToken(token);
      const headers = this.getHeaders(cloudTok);
      const response = await axios.get(url, { headers, timeout: config.siseli.timeout });
      return {
        success: true,
        status: response.status,
        data: response.data
      };
    } catch (error) {
      console.warn(`[Siseli API GET ${endpoint} Error]:`, error.response?.data || error.message);
      return {
        success: false,
        status: error.response?.status || 500,
        data: error.response?.data || { code: -1, message: error.message }
      };
    }
  }

  // Helper methods cho quản lý khách hàng
  async getSubordinates(token) {
    return this.get('/user/subordinate/list', token);
  }

  async createAccount(token, data) {
    return this.post('/user/create/account', data, token);
  }

  async getUserInfo(token, userId) {
    return this.get(`/user/info?userId=${userId}`, token);
  }

  async updateUserInfo(token, data) {
    return this.post('/user/update/info', data, token);
  }

  async updatePassword(token, data) {
    return this.post('/user/update/authPassword', data, token);
  }

  async deleteAccount(token) {
    return this.post('/user/logout/account', {}, token);
  }

  async addUserToGroup(token, groupId, userId) {
    return this.post('/user/group/add/user', { groupId, userId }, token);
  }
}

module.exports = new SiseliClient();
