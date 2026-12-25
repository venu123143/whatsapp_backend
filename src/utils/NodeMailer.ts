import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../config/env.js";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

let transporterInstance: Transporter | null = null;

const getTransporter = (): Transporter => {
  if (!transporterInstance) {
    transporterInstance = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.port === 465,
      auth: {
        user: env.smtp.user,
        pass: env.smtp.password,
      },
    });
  }
  return transporterInstance;
};

export const sendEmail = async (data: EmailMessage): Promise<void> => {
  await getTransporter().sendMail({
    from: env.smtp.user,
    to: data.to,
    subject: data.subject,
    text: data.text,
    html: data.html,
  });
};

export type { EmailMessage as Email };
export default sendEmail;
