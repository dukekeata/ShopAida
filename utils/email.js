const nodemailer = require('nodemailer');

let testAccount = null;
let transporter = null;

function hasSmtpConfig() {
  return Boolean(
    process.env.SMTP_HOST &&
    process.env.SMTP_USER &&
    process.env.SMTP_PASS &&
    !process.env.SMTP_USER.includes('your_email') &&
    !process.env.SMTP_PASS.includes('your_app_password')
  );
}

async function initTransporter() {
  if (transporter) return transporter;

  if (hasSmtpConfig()) {
    const port = parseInt(process.env.SMTP_PORT, 10) || 587;
    console.log(`📧 SMTP configured: host=${process.env.SMTP_HOST}, port=${port}, user=${process.env.SMTP_USER ? 'set' : 'missing'}, from=${process.env.SMTP_FROM ? 'set' : 'default'}`);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      family: 4,
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 20000,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
      }
    });
    console.log(`📧 SMTP transporter initialized: ${process.env.SMTP_HOST}`);
    return transporter;
  }

  if (process.env.NODE_ENV === 'production') {
    console.warn('⚠️ SMTP is not configured in production; emails will not be delivered.');
    return null;
  }

  try {
    testAccount = await nodemailer.createTestAccount();
    transporter = nodemailer.createTransport({
      host: 'smtp.ethereal.email',
      port: 587,
      secure: false,
      auth: {
        user: testAccount.user,
        pass: testAccount.pass
      }
    });
    console.log(`📧 Ethereal Email test account initialized: ${testAccount.user}`);
    return transporter;
  } catch (error) {
    console.error('Failed to initialize Ethereal Email test account', error);
    return null;
  }
}

async function sendEmail(options) {
  const tp = await initTransporter();
  if (!tp) {
    return { delivered: false, reason: 'Email delivery is not configured.' };
  }

  try {
    const info = await tp.sendMail({
      from: process.env.SMTP_FROM || '"ShopAida" <noreply@shopaida.com>',
      ...options
    });
    console.log('📧 Message sent: %s', info.messageId);
    const previewUrl = nodemailer.getTestMessageUrl(info);
    if (previewUrl) {
      console.log('📧 Preview URL: %s', previewUrl);
    }
    return { delivered: true, messageId: info.messageId, previewUrl };
  } catch (error) {
    console.error('Error sending email:', {
      code: error.code || 'UNKNOWN',
      responseCode: error.responseCode || null,
      command: error.command || null,
      message: error.message || 'Email delivery failed.'
    });
    return { delivered: false, reason: error.message || 'Email delivery failed.' };
  }
}

const sendOrderConfirmation = async (userEmail, order) => {
  const itemsHtml = order.items.map(item => `<li>${item.quantity}x ${item.name} - $${item.price}</li>`).join('');
  const totalAmount = order.totalAmount;

  await sendEmail({
    to: userEmail,
    subject: `Order Confirmation - #${order._id || order.id}`,
    html: `
      <h1>Thank you for your order!</h1>
      <p>Your order <strong>#${order._id || order.id}</strong> has been successfully placed.</p>
      <h3>Order Details:</h3>
      <ul>${itemsHtml}</ul>
      <p><strong>Total Amount:</strong> $${totalAmount}</p>
      <p>We will notify you once your order is shipped.</p>
    `
  });
};

const sendOrderDeclined = async (userEmail, orderId, reason = 'Payment declined') => {
  await sendEmail({
    to: userEmail,
    subject: `Order Declined - #${orderId}`,
    html: `
      <h1>Order Declined</h1>
      <p>We are sorry, but your order <strong>#${orderId}</strong> could not be processed.</p>
      <p><strong>Reason:</strong> ${reason}</p>
      <p>Please try again or contact support for assistance.</p>
    `
  });
};

const sendPasswordResetEmail = async (userEmail, resetToken, resetUrl) => {
  console.log(`🔑 PASSWORD RESET TOKEN for ${userEmail}: ${resetToken}`);
  console.log(`🔗 RESET URL: ${resetUrl}`);

  return sendEmail({
    to: userEmail,
    subject: 'Password Reset Request - ShopAida',
    html: `
      <h1>Password Reset Request</h1>
      <p>You requested a password reset for your ShopAida account.</p>
      <p>Click the link below or copy and paste it into your browser to reset your password (link expires in 1 hour):</p>
      <p><a href="${resetUrl}" style="padding:10px 18px;background:#114b8c;color:#fff;text-decoration:none;border-radius:6px;display:inline-block;">Reset Password</a></p>
      <p>Or use this token directly: <code>${resetToken}</code></p>
      <p>If you did not request this, please ignore this email.</p>
    `
  });
};

const sendVerificationEmail = async (userEmail, verificationUrl) => {
  await sendEmail({
    to: userEmail,
    subject: 'Verify Your Email - ShopAida',
    html: `
      <h1>Verify Your Email</h1>
      <p>Thank you for registering with ShopAida.</p>
      <p>Click the link below to verify your email address (expires in 24 hours):</p>
      <p><a href="${verificationUrl}" style="padding:10px 18px;background:#114b8c;color:#fff;text-decoration:none;border-radius:6px;display:inline-block;">Verify Email</a></p>
    `
  });
};

module.exports = {
  sendOrderConfirmation,
  sendOrderDeclined,
  sendPasswordResetEmail,
  sendVerificationEmail
};
