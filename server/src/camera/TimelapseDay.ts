/**
 * `ready` days have a video, `pending` days are waiting for one, and a `recording` day is still
 * getting images.
 */
export type TimelapseVideoStatus = "ready" | "pending" | "recording";

/** A day with timelapse images, named YYYY-MM-DD for the date its capture window started. */
export type TimelapseDay = { day: string; video: TimelapseVideoStatus };
