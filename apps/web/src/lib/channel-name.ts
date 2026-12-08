import { z } from "zod";

export const channelNameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{0,39}$/, "Use lowercase letters, numbers and dashes (max 40)");

export const MAX_TOPIC_LENGTH = 250;

export const channelTopicSchema = z
  .string()
  .trim()
  .max(MAX_TOPIC_LENGTH, `Keep the topic under ${MAX_TOPIC_LENGTH} characters`)
  .transform((t) => (t ? t.replace(/\s+/g, " ") : null));
