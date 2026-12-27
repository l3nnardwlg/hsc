import nodemailer, { type Transporter } from 'nodemailer';
import type { AppConfig } from './config.js';

export interface VerificationMailer {
  sendVerification(email: string, displayName: string, url: string): Promise<void>;
}

export class SmtpVerificationMailer implements VerificationMailer {
  private readonly transport: Transporter;

  constructor(
    smtp: NonNullable<AppConfig['smtp']>,
  ) {
    this.transport = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      requireTLS: !smtp.secure,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
      auth: { user: smtp.user, pass: smtp.pass },
    });
    this.from = smtp.from;
  }

  private readonly from: string;

  async sendVerification(email: string, displayName: string, url: string): Promise<void> {
    await this.transport.sendMail({
      from: this.from,
      to: email,
      subject: 'Verify your HSC account',
      text: `Hello ${displayName},\n\nVerify your HSC account by opening this link:\n${url}\n\nThe link expires soon and can be used once.`,
    });
  }
}
