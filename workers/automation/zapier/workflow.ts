// Zapier entrypoint for Railway-controlled hourly first-episode series promos.
// Connection alias: zeo_facebook -> 02247121-a2f4-8607-89f9-71bdcf878b71.
// Trigger: WebHookCLIAPI / hook_v2 / version 1.2.2 / params {} / no auth.
// Railway selects each series once, renders Episode 1 plus its five-second
// continuation end card, and controls the hourly cadence and exact series URL.
import { defineDurable } from "@zapier/zapier-durable";
import { createZapierSdk } from "@zapier/zapier-sdk";
import { z } from "zod";

// Automatic SDK HTTP retries could repeat a write with an uncertain outcome.
const sdk = createZapierSdk({ maxNetworkRetries: 0, debug: false });
const WORKER = "https://video-worker-staging-2705e2ce.up.railway.app";
const PAGE = "1438745002661985";
const ID = /^[a-f0-9]{32}$/;
const CAPABILITY = /^[A-Za-z0-9_-]{43}$/;
const VIDEO_ID = /^[1-9][0-9]{0,31}$/;
const SOURCE_ID = /^zs_(?!ref_)[A-Za-z0-9_-]{1,120}$/;
const WATCH_ORIGIN = "https://www.zeoz.me";

const InputSchema = z.object({
  delivery_id: z.string().nullable().optional(),
  capability: z.string().nullable().optional(),
  dryRun: z.boolean().nullable().optional(),
}).loose();

type RecordValue = Record<string, unknown>;
type Claim = {
  delivery_id: string;
  job_id: string;
  page_id: string;
  title: string;
  description: string;
  video_url: string;
  expires: number;
  receipt_capability: string;
  publish_allowed: true;
  publication_policy: "first_episode";
  source_drama_id: string;
  episode: 1;
  end_card_version: "series-promo-v1";
  end_card_seconds: 5;
  continuation_url: string;
};
type PublishResult =
  | { status: "skipped" | "held"; reason: string; delivery_id: string }
  | {
      status: "uploaded";
      delivery_id: string;
      job_id: string;
      video_id: string;
      receipt_capability: string;
    };

function object(value: unknown): RecordValue | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as RecordValue : undefined;
}

// Webhooks custom action's documented raw-response keys are response/status/headers.
// Fail closed on an unexpected wrapper; never log its body, URLs or headers.
function rawResponse(value: unknown): { status: number; body: RecordValue } {
  const item = object(value);
  const status = typeof item?.status === "number" ? item.status
    : typeof item?.status === "string" && /^[1-5][0-9]{2}$/.test(item.status)
      ? Number(item.status) : 0;
  if (!item || !Number.isInteger(status) || status < 100 || status > 599 ||
      typeof item.response !== "string" || item.response.length > 32768) {
    throw new Error("Unexpected worker response");
  }
  let body: RecordValue | undefined;
  try { body = object(JSON.parse(item.response)); } catch { /* sanitized below */ }
  if (!body) throw new Error("Unexpected worker response");
  return { status, body };
}

function validatedClaim(value: RecordValue, delivery: string, now: number): Claim | undefined {
  if (value.delivery_id !== delivery || typeof value.job_id !== "string" ||
      !ID.test(value.job_id) || value.page_id !== PAGE || value.publish_allowed !== true ||
      typeof value.title !== "string" || value.title.length < 1 || value.title.length > 180 ||
      typeof value.description !== "string" || value.description.length > 10000 ||
      typeof value.receipt_capability !== "string" || !CAPABILITY.test(value.receipt_capability) ||
      typeof value.expires !== "number" || !Number.isSafeInteger(value.expires) ||
      value.expires <= now + 180 || typeof value.video_url !== "string" ||
      value.publication_policy !== "first_episode" || value.episode !== 1 ||
      value.end_card_version !== "series-promo-v1" || value.end_card_seconds !== 5 ||
      typeof value.source_drama_id !== "string" || !SOURCE_ID.test(value.source_drama_id) ||
      typeof value.continuation_url !== "string") return undefined;
  // Legacy sequential claims and a generic homepage link cannot be promoted.
  // Exact equality excludes encoded IDs, additional parameters, credentials,
  // ports, fragments, and links that lead to a different series or episode.
  const continuation = `${WATCH_ORIGIN}/watch/${value.source_drama_id}?season=1&episode=2`;
  if (value.continuation_url !== continuation ||
      !value.description.split(/\s+/).includes(continuation)) return undefined;
  let url: URL;
  try { url = new URL(value.video_url); } catch { return undefined; }
  if (url.origin !== WORKER || url.username || url.password || url.search || url.hash ||
      !new RegExp(`^/clips/${value.job_id}/[A-Za-z0-9_-]{43}$`).test(url.pathname) ||
      value.video_url !== `${WORKER}${url.pathname}`) return undefined;
  return value as Claim;
}

export default defineDurable({
  name: "ZeoStream — hourly first-episode series promotions",
  inputSchema: InputSchema,
  run: async (ctx, rawInput) => {
    const input = InputSchema.parse(rawInput);

    // Harmless draft/live diagnostic. This branch never claims or publishes.
    if (input.dryRun === true) {
      return await ctx.step({
        name: "publisher-health-check",
        maxAttempts: 1,
        run: async () => {
          try {
            const response = await sdk.runAction({
              appKey: "WebHookCLIAPI",
              actionType: "write",
              actionKey: "custom",
              inputs: {
                url: `${WORKER}/publisher/health`, method: "GET",
                headers: { Accept: "application/json" },
                pass_through: false, return_raw_response: true,
              },
              timeoutSeconds: 30,
            });
            const result = rawResponse(response.data[0]);
            return {
              status: result.status === 200 ? "health_checked" : "health_unavailable",
              dry_run: true,
              http_status: result.status,
              enabled: result.body.enabled === true,
              page_id: PAGE,
            };
          } catch {
            return { status: "health_unavailable", dry_run: true, page_id: PAGE };
          }
        },
      });
    }

    const delivery = input.delivery_id ?? "";
    const capability = input.capability ?? "";
    if (!ID.test(delivery) || !CAPABILITY.test(capability)) {
      return { status: "skipped", reason: "invalid_delivery" };
    }

    // Keep the atomic server claim and Facebook write in ONE journaled step.
    // Separately memoizing a successful claim could allow a replayed write.
    const published: PublishResult = await ctx.step({
      name: "claim-and-publish-once",
      maxAttempts: 1,
      run: async (): Promise<PublishResult> => {
        let claim: Claim | undefined;
        try {
          const response = await sdk.runAction({
            appKey: "WebHookCLIAPI",
            actionType: "write",
            actionKey: "custom",
            inputs: {
              url: `${WORKER}/publisher/claim`, method: "POST",
              headers: { "Content-Type": "application/json", Accept: "application/json" },
              data: JSON.stringify({ delivery_id: delivery, capability }),
              pass_through: false, return_raw_response: true,
            },
            timeoutSeconds: 30,
            // Deliberately NO idempotencyKey: every execution needs a fresh claim.
          });
          const result = rawResponse(response.data[0]);
          if (result.status !== 200) {
            return {
              status: "skipped", reason: "claim_not_granted", delivery_id: delivery,
            };
          }
          claim = validatedClaim(result.body, delivery, Math.floor(Date.now() / 1000));
          if (!claim) {
            return { status: "held", reason: "invalid_claim_response", delivery_id: delivery };
          }
        } catch {
          // A network failure may happen after the server reserves the delivery.
          return { status: "held", reason: "claim_outcome_unknown", delivery_id: delivery };
        }

        try {
          const uploaded = await sdk.runAction({
            appKey: "FacebookV2CLIAPI",
            actionType: "write",
            actionKey: "page_video",
            connection: "zeo_facebook",
            inputs: {
              page: PAGE,
              source: claim.video_url,
              title: claim.title,
              description: claim.description,
            },
            // Applies ONLY to Facebook; the server reservation remains permanent.
            idempotencyKey: `zeostream:facebook:${PAGE}:${claim.job_id}:v1`,
            timeoutSeconds: 180,
          });
          const videoId = object(uploaded.data[0])?.id;
          if (typeof videoId !== "string" || !VIDEO_ID.test(videoId)) {
            return { status: "held", reason: "facebook_outcome_unknown", delivery_id: delivery };
          }
          return {
            status: "uploaded", delivery_id: delivery, job_id: claim.job_id,
            video_id: videoId, receipt_capability: claim.receipt_capability,
          };
        } catch {
          // Never throw/retry an ambiguous upload or print SDK exception details.
          return { status: "held", reason: "facebook_outcome_unknown", delivery_id: delivery };
        }
      },
    });

    if (published.status !== "uploaded") return published;

    // Only receipt persistence retries. Replays never upload the video again.
    let receiptRecorded = false;
    try {
      receiptRecorded = await ctx.step({
        name: "record-facebook-receipt",
        maxAttempts: 3,
        retryDelaySeconds: 5,
        run: async () => {
          try {
            const response = await sdk.runAction({
              appKey: "WebHookCLIAPI",
              actionType: "write",
              actionKey: "custom",
              inputs: {
                url: `${WORKER}/publisher/complete`, method: "POST",
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                data: JSON.stringify({
                  delivery_id: published.delivery_id,
                  capability: published.receipt_capability,
                  video_id: published.video_id,
                }),
                pass_through: false, return_raw_response: true,
              },
              timeoutSeconds: 30,
            });
            const result = rawResponse(response.data[0]);
            if (result.status !== 200 || result.body.status !== "published" ||
                result.body.video_id !== published.video_id ||
                typeof result.body.idempotent !== "boolean") {
              throw new Error("Receipt not recorded");
            }
            return true;
          } catch {
            throw new Error("Receipt not recorded");
          }
        },
      });
    } catch { /* Keep the permanent reservation and report the known video ID. */ }

    // Do not return runtime capabilities, media URLs, response bodies or headers.
    return {
      status: receiptRecorded ? "published" : "receipt_pending",
      delivery_id: published.delivery_id,
      job_id: published.job_id,
      video_id: published.video_id,
      page_id: PAGE,
    };
  },
});
