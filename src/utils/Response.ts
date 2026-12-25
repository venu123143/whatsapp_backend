import type { Response } from "express";
import type { HttpStatusCode } from "../types/index.js";

interface ResponsePayload {
  message: string;
  [key: string]: unknown;
}

const RESPONSE = {
  SuccessResponse: (
    res: Response,
    status: Extract<HttpStatusCode, 200 | 201>,
    data: ResponsePayload
  ): Response => res.status(status).json({ success: true, ...data }),

  FailureResponse: (
    res: Response,
    status: number,
    data: ResponsePayload
  ): Response => res.status(status).json({ success: false, ...data, status }),
};

export default RESPONSE;
