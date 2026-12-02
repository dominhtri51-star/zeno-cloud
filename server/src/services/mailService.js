const nodemailer = require('nodemailer');
const axios = require('axios');
const crypto = require('crypto');

/**
 * Zeno Solar Instant Transactional Mailer
 * - Ưu tiên 1: Resend HTTPS API (otp@sungo.vn - đã xác thực DKIM + SPF subdomain send.sungo.vn, tốc độ ~0.25s, 100% Primary Inbox)
 * - Ưu tiên 2: SMTP trực tiếp (Zoho / Gmail App Password) với kết nối TLS Pool giữ sẵn (~0.5s)
 */
class MailService {
  constructor() {
    this._transporter = null;
    this._transporterKey = '';
    this._resolvedHost = null;
  }

  hasResend() {
    return Boolean(String(process.env.RESEND_API_KEY || '').trim());
  }

  isConfigured() {
    if (this.hasResend()) return true;
    const user = String(process.env.SMTP_USER || '').trim();
    const pass = String(process.env.SMTP_PASS || '').trim();
    return Boolean(user && pass);
  }

  _getConfig() {
    const user = String(process.env.SMTP_USER || '').trim();
    const pass = String(process.env.SMTP_PASS || '').replace(/\s+/g, '').trim();
    const isGmail = user.toLowerCase().endsWith('@gmail.com');
    const explicitHost = String(process.env.SMTP_HOST || '').trim();
    const host = this._resolvedHost || explicitHost || (isGmail ? 'smtp.gmail.com' : 'smtppro.zoho.com');
    const port = Number(process.env.SMTP_PORT || 465);
    const secure = port === 465;
    const senderName = String(process.env.SMTP_FROM_NAME || 'Zeno Solar - SUNGO').trim();
    const fromEmail = String(process.env.SMTP_FROM_EMAIL || user).trim();
    return {
      user,
      pass,
      isGmail,
      explicitHost,
      host,
      port,
      secure,
      from: `"${senderName}" <${fromEmail}>`,
      fromEmail
    };
  }

  _buildTransporter(host, port, secure, user, pass) {
    return nodemailer.createTransport({
      pool: true,
      maxConnections: 3,
      maxMessages: 100,
      host,
      port,
      secure,
      auth: { user, pass },
      connectionTimeout: 6000,
      greetingTimeout: 5000,
      socketTimeout: 10000
    });
  }

  _getTransporter() {
    const cfg = this._getConfig();
    const key = `${cfg.host}:${cfg.port}:${cfg.user}:${cfg.pass.slice(0, 4)}`;
    if (!this._transporter || this._transporterKey !== key) {
      if (this._transporter) {
        try { this._transporter.close(); } catch (e) {}
      }
      this._transporter = this._buildTransporter(cfg.host, cfg.port, cfg.secure, cfg.user, cfg.pass);
      this._transporterKey = key;
    }
    return { transporter: this._transporter, cfg };
  }

  /**
   * Gửi mã xác thực OTP 6 số (Đăng ký hoặc Khôi phục mật khẩu)
   * Thiết kế chuẩn Transactional Email (multipart/alternative text + HTML tinh gọn, không ảnh ngoài, không link rác)
   * để đạt điểm chống Spam tối đa trên Gmail / Outlook / iCloud.
   */
  async sendOtpEmail(toEmail, otpCode, { purpose = 'register', accountName = '' } = {}) {
    if (!this.isConfigured()) {
      const err = new Error('SMTP_NOT_CONFIGURED');
      err.code = 'SMTP_NOT_CONFIGURED';
      throw err;
    }

    const recipient = String(toEmail || '').trim().toLowerCase();
    const code = String(otpCode || '').trim();
    const isReset = purpose === 'reset';
    const actionLabel = isReset ? 'đặt lại mật khẩu' : 'đăng ký tài khoản';
    const greetingName = accountName ? ` ${accountName}` : '';

    // Đưa mã 6 số lên tiêu đề để iOS / Android gợi ý điền nhanh 1 chạm ngay trên bàn phím
    const subject = `${code} là mã xác thực Zeno Solar của bạn`;

    const text = [
      `Xin chào${greetingName},`,
      '',
      `Mã xác thực để ${actionLabel} trên ứng dụng Zeno Solar của bạn là: ${code}`,
      '',
      'Mã này có hiệu lực trong 10 phút. Vì lý do bảo mật, vui lòng không chia sẻ mã này cho bất kỳ ai.',
      '',
      'Nếu bạn không thực hiện yêu cầu này, bạn có thể bỏ qua email này.',
      '',
      'Trân trọng,',
      'Đội ngũ kỹ thuật Zeno Solar - Công ty TNHH Điện Mặt Trời SUNGO',
      'Website: https://www.sungo.vn | Hỗ trợ: contact@sungo.vn'
    ].join('\n');

    const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Mã xác thực Zeno Solar</title>
</head>
<body style="margin:0;padding:24px 12px;background-color:#f4f7f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:520px;margin:0 auto;background-color:#ffffff;border-radius:12px;border:1px solid #e2e8f0;">
    <tr>
      <td style="padding:28px 28px 20px 28px;">
        <div style="font-size:18px;font-weight:700;color:#0f766e;margin-bottom:16px;">Zeno Solar &bull; SUNGO</div>
        <p style="margin:0 0 12px 0;font-size:15px;line-height:1.6;">Xin chào<strong>${greetingName ? escapeHtml(greetingName) : ''}</strong>,</p>
        <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;">Bạn vừa yêu cầu mã xác thực để ${actionLabel} trên hệ thống giám sát năng lượng <strong>Zeno Solar</strong>. Vui lòng nhập mã gồm 6 chữ số dưới đây:</p>
        <div style="text-align:center;margin:20px 0;padding:18px 16px;background-color:#f0fdfa;border:1px solid #99f6e4;border-radius:10px;">
          <span style="font-size:30px;font-weight:700;letter-spacing:8px;color:#0f766e;font-family:'Courier New',Courier,monospace;">${escapeHtml(code)}</span>
        </div>
        <p style="margin:0 0 12px 0;font-size:13px;line-height:1.6;color:#475569;">Mã xác thực có hiệu lực trong vòng <strong>10 phút</strong>. Tuyệt đối không chia sẻ mã này cho người khác.</p>
        <p style="margin:0;font-size:13px;line-height:1.6;color:#64748b;">Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email này.</p>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 28px;border-top:1px solid #f1f5f9;font-size:12px;color:#64748b;line-height:1.5;">
        Công ty TNHH Điện Mặt Trời SUNGO<br>
        121A-123-125 Tân Thắng, Tòa nhà Mộc Gia, Phường Tân Sơn Nhì, TP. Hồ Chí Minh
      </td>
    </tr>
  </table>
</body>
</html>`;

    if (this.hasResend()) {
      const apiKey = String(process.env.RESEND_API_KEY || '').trim();
      const senderName = String(process.env.SMTP_FROM_NAME || 'Zeno Solar - SUNGO').trim();
      const fromEmail = String(process.env.RESEND_FROM_EMAIL || process.env.SMTP_FROM_EMAIL || 'otp@sungo.vn').trim();
      const replyTo = String(process.env.SMTP_REPLY_TO || 'contact@sungo.vn').trim();
      const res = await axios.post(
        'https://api.resend.com/emails',
        {
          from: `${senderName} <${fromEmail}>`,
          to: [recipient],
          reply_to: replyTo,
          subject,
          text,
          html,
          headers: {
            'X-Auto-Response-Suppress': 'OOF, AutoReply'
          }
        },
        {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
          },
          timeout: 8000
        }
      );
      return { success: true, messageId: res.data?.id || '', host: 'api.resend.com' };
    }

    const { transporter, cfg } = this._getTransporter();
    const domainPart = (cfg.fromEmail.split('@')[1] || 'sungo.vn').trim();
    const messageId = `<zeno-otp-${Date.now()}-${crypto.randomBytes(6).toString('hex')}@${domainPart}>`;

    const mailOptions = {
      from: cfg.from,
      to: recipient,
      replyTo: cfg.fromEmail,
      subject,
      text,
      html,
      messageId,
      headers: {
        'X-Auto-Response-Suppress': 'OOF, AutoReply',
        'Auto-Submitted': 'auto-generated'
      }
    };

    try {
      const info = await transporter.sendMail(mailOptions);
      return { success: true, messageId: info.messageId, host: cfg.host };
    } catch (firstErr) {
      // Tự động chuyển đổi dự phòng giữa smtppro.zoho.com và smtp.zoho.com cho tên miền riêng Zoho (@sungo.vn)
      if (!cfg.isGmail && !cfg.explicitHost) {
        const fallbackHost = cfg.host === 'smtppro.zoho.com' ? 'smtp.zoho.com' : 'smtppro.zoho.com';
        console.warn(`[MailService] Thử lại qua máy chủ Zoho dự phòng (${fallbackHost}) do lỗi trên ${cfg.host}: ${firstErr.message}`);
        this._resolvedHost = fallbackHost;
        const retry = this._getTransporter();
        const info = await retry.transporter.sendMail(mailOptions);
        return { success: true, messageId: info.messageId, host: fallbackHost };
      }
      throw firstErr;
    }
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

module.exports = new MailService();
