import os from "os";
import type { WorkerLogLevel } from "mediasoup/types";
import { MEETSPACE_LIMITS } from "../constants/meetspace.constants.js";

export interface MeetspaceConfig {
  enabled: boolean;
  worker_count: number;
  log_level: WorkerLogLevel;
  rtc_min_port: number;
  rtc_max_port: number;
  announced_ip: string;
  max_peers_per_room: number;
  ring_timeout_ms: number;
}

const VALID_LOG_LEVELS = new Set<WorkerLogLevel>(["debug", "warn", "error", "none"]);

const parseInteger = (raw_value: string | undefined, fallback_value: number): number => {
  const parsed_value = Number.parseInt(raw_value ?? "", 10);
  return Number.isFinite(parsed_value) && parsed_value > 0 ? parsed_value : fallback_value;
};

const resolveLogLevel = (raw_level: string | undefined): WorkerLogLevel => {
  const normalized_level = (raw_level ?? "").trim().toLowerCase() as WorkerLogLevel;
  return VALID_LOG_LEVELS.has(normalized_level) ? normalized_level : "warn";
};

const resolveLocalIpv4 = (): string => {
  const network_interfaces = os.networkInterfaces();
  for (const interface_list of Object.values(network_interfaces)) {
    if (!interface_list) continue;
    for (const interface_entry of interface_list) {
      if (interface_entry.family === "IPv4" && !interface_entry.internal) {
        return interface_entry.address;
      }
    }
  }
  return "127.0.0.1";
};

export const loadMeetspaceConfig = (): MeetspaceConfig => {
  const cpu_count = Math.max(1, os.cpus().length);
  const configured_workers = parseInteger(process.env.MEETSPACE_WORKERS, Math.min(cpu_count, 2));
  const env_announced_ip = process.env.MEETSPACE_ANNOUNCED_IP?.trim() || process.env.ANNOUNCED_IP?.trim();

  return {
    enabled: process.env.MEETSPACE_ENABLED !== "false",
    worker_count: Math.min(configured_workers, cpu_count),
    log_level: resolveLogLevel(process.env.MEETSPACE_LOG_LEVEL),
    rtc_min_port: parseInteger(process.env.RTC_MIN_PORT, 20000),
    rtc_max_port: parseInteger(process.env.RTC_MAX_PORT, 20500),
    announced_ip: env_announced_ip || resolveLocalIpv4(),
    max_peers_per_room: parseInteger(process.env.MEETSPACE_MAX_PEERS, MEETSPACE_LIMITS.MAX_PEERS_PER_ROOM),
    ring_timeout_ms: parseInteger(process.env.MEETSPACE_RING_TIMEOUT_MS, MEETSPACE_LIMITS.RING_TIMEOUT_MS),
  };
};
